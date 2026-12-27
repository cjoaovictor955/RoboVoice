#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <mmsystem.h>
#include <mmreg.h>
#include <sapi.h>
#include <mfapi.h>
#include <mferror.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <wrl/client.h>
#include "rvdsp.h"
#include <algorithm>
#include <array>
#include <atomic>
#include <bit>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <cwchar>
#include <memory>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace {
using Microsoft::WRL::ComPtr;
using Bytes = std::vector<uint8_t>;
using Samples = std::vector<int16_t>;
constexpr size_t maxBytes = 128 * 1024 * 1024;
constexpr int micRate = 16000;

struct Failure { const wchar_t* text; HRESULT hr = S_OK; };
void check(HRESULT hr, const wchar_t* text = L"Falha no serviço de voz do Windows.") {
    if (FAILED(hr)) throw Failure{text, hr};
}
template<class T> ComPtr<T> create(REFCLSID clsid) {
    ComPtr<T> object;
    check(CoCreateInstance(clsid, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&object)));
    return object;
}
struct Apartment {
    Apartment() { check(CoInitializeEx(nullptr, COINIT_MULTITHREADED)); }
    ~Apartment() { CoUninitialize(); }
};

enum State { idle, active, finishing, cancelled };
std::atomic<State> state{idle};
std::atomic<float> level{0};

// Only text is copied to the UI. Keep every COM object on the recognition
// thread. A hypothesis replaces the last guess, never the confirmed text.
constexpr size_t previewLimit = 512;
SRWLOCK previewLock = SRWLOCK_INIT;
std::array<wchar_t, previewLimit> preview{};
size_t previewSize = 0;

constexpr std::wstring_view tail(std::wstring_view text, size_t limit) noexcept {
    if (text.size() <= limit) return text;
    text.remove_prefix(text.size() - limit);
    if (!text.empty() && text.front() >= 0xdc00 && text.front() <= 0xdfff) text.remove_prefix(1);
    return text;
}
constexpr size_t composePreview(std::span<wchar_t> output, std::wstring_view confirmed,
                                std::wstring_view guess) noexcept {
    guess = tail(guess, output.size());
    auto space = output.size() - guess.size();
    if (!guess.empty() && space) --space; // separate the two parts
    confirmed = tail(confirmed, space);
    size_t count = 0;
    for (wchar_t ch : confirmed) output[count++] = ch;
    if (!confirmed.empty() && !guess.empty()) output[count++] = L' ';
    for (wchar_t ch : guess) output[count++] = ch;
    return count;
}
// These invariants must hold even on command-only engines that never
// deliver a hypothesis. In particular, never split a UTF-16 pair.
static_assert([] {
    wchar_t sample[8]{};
    auto matches = [&](auto text, auto guess, auto expected) {
        const auto count = composePreview(sample, text, guess);
        return std::wstring_view(sample, count) == expected;
    };
    return matches(L"olá", L"bom", L"olá bom") && matches(L"olá", L"boa", L"olá boa")
        && matches(L"olá", L"", L"olá") && matches(L"", L"", L"")
        && matches(L"12345678", L"dia", L"5678 dia")
        && matches(L"ok", L"A\U0001f9161234567", L"1234567");
}());
void publishPreview(std::wstring_view confirmed = {}, std::wstring_view guess = {}) noexcept {
    AcquireSRWLockExclusive(&previewLock);
    SecureZeroMemory(preview.data(), sizeof(preview));
    previewSize = state.load() == cancelled ? 0 : composePreview(preview, confirmed, guess);
    ReleaseSRWLockExclusive(&previewLock);
}
struct Activity {
    Activity() {
        State expected = idle;
        if (!state.compare_exchange_strong(expected, active))
            throw Failure{L"Outra operação de voz está em andamento."};
    }
    ~Activity() { publishPreview(); level = 0; state = idle; }
};
void ensureActive(bool allowFinished = false) {
    const auto current = state.load();
    if (current == cancelled || (current == finishing && !allowFinished))
        throw Failure{L"Operação de voz interrompida."};
}
struct Library {
    HMODULE module;
    explicit Library(HMODULE mod) : module(mod) {
        if (!mod) throw Failure{L"Componente de áudio ausente. Confira o pacote do aplicativo e os recursos de mídia do Windows."};
    }
    Library(const Library&) = delete;
    ~Library() { FreeLibrary(module); }
    template<class T> T get(const char* name) const {
        auto proc = GetProcAddress(module, name);
        if (!proc) throw Failure{L"Versão incompatível do componente de áudio."};
        return std::bit_cast<T>(proc);
    }
};
WAVEFORMATEX format(DWORD rate) {
    return { WAVE_FORMAT_PCM, 1, rate, rate * 2, 2, 16, 0 };
}
ComPtr<IStream> memory(std::span<const uint8_t> bytes = {}) {
    ComPtr<IStream> stream;
    check(CreateStreamOnHGlobal(nullptr, TRUE, &stream));
    if (!bytes.empty()) {
        ULONG written = 0;
        check(stream->Write(bytes.data(), static_cast<ULONG>(bytes.size()), &written));
        if (written != bytes.size()) throw Failure{L"Áudio incompleto em memória."};
        check(stream->Seek({}, STREAM_SEEK_SET, nullptr));
    }
    return stream;
}
Bytes readStream(IStream* input) {
    STATSTG info{};
    check(input->Stat(&info, STATFLAG_NONAME));
    if (!info.cbSize.QuadPart || info.cbSize.QuadPart > maxBytes)
        throw Failure{L"Áudio vazio ou acima do limite de 128 MiB."};
    Bytes result(static_cast<size_t>(info.cbSize.QuadPart));
    check(input->Seek({}, STREAM_SEEK_SET, nullptr));
    ULONG read = 0;
    check(input->Read(result.data(), static_cast<ULONG>(result.size()), &read));
    if (read != result.size()) throw Failure{L"Leitura de áudio incompleta."};
    return result;
}
CLSID oneCoreClass(const wchar_t* name) {
    CLSID id{};
    check(CLSIDFromProgID(name, &id), L"Componente OneCore de fala indisponível.");
    return id;
}
ComPtr<ISpStream> speechStream(IStream* source, DWORD rate, bool oneCore = false) {
    auto stream = create<ISpStream>(oneCore ? oneCoreClass(L"SAPI_OneCore.SpStream") : CLSID_SpStream);
    auto type = format(rate);
    check(stream->SetBaseStream(source, SPDFID_WaveFormatEx, &type));
    return stream;
}

#include "voice_media.h"
#include "voice_fx.h"

// Duplex is deliberately disallowed. Optionally leave time for the physical
// speaker to decay before the next microphone turn, including after a purge.
std::atomic<ULONGLONG> speakerEnded{0};
struct SpeakerGuard {
    bool playback;
    ~SpeakerGuard() { if (playback) speakerEnded = GetTickCount64(); }
};

struct Token { ComPtr<ISpObjectToken> token; std::wstring name; bool portuguese; bool oneCore; };
using ComString = std::unique_ptr<wchar_t, decltype(&CoTaskMemFree)>;
std::wstring tokenValue(ISpDataKey* token, const wchar_t* key) {
    wchar_t* text = nullptr;
    const HRESULT hr = token->GetStringValue(key, &text);
    ComString owner(text, CoTaskMemFree);
    return SUCCEEDED(hr) && text ? text : L"";
}
std::vector<Token> installed(bool recognizers) {
    std::vector<Token> result;
    const std::array<const wchar_t*,2> categories = recognizers
        ? std::array{SPCAT_RECOGNIZERS, L"HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Speech_OneCore\\Recognizers"}
        : std::array{SPCAT_VOICES, L"HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Speech_OneCore\\Voices"};
    for (const auto* path : categories) {
        const bool oneCore = recognizers && path == categories.back();
        CLSID categoryClass = CLSID_SpObjectTokenCategory;
        if (oneCore && FAILED(CLSIDFromProgID(L"SAPI_OneCore.SpObjectTokenCategory", &categoryClass))) continue;
        auto category = create<ISpObjectTokenCategory>(categoryClass);
        ComPtr<IEnumSpObjectTokens> tokens;
        if (FAILED(category->SetId(path, FALSE)) || FAILED(category->EnumTokens(nullptr, nullptr, &tokens))) continue;
        for (;;) {
            ComPtr<ISpObjectToken> token;
            ULONG read = 0;
            if (tokens->Next(1, &token, &read) != S_OK || read != 1) break;
            ComPtr<ISpDataKey> attrs;
            if (FAILED(token->OpenKey(L"Attributes", &attrs))) continue;
            const auto language = tokenValue(attrs.Get(), L"Language");
            const bool portuguese = wcstoul(language.c_str(), nullptr, 16) == 0x416;
            auto name = tokenValue(token.Get(), nullptr);
            if (name.empty()) name = tokenValue(attrs.Get(), L"Name");
            if (name.empty() || name.size() > 1024 || name.find_first_of(L"\r\n") != std::wstring::npos) continue;
            if (recognizers && !portuguese) continue;
            if (std::any_of(result.begin(), result.end(), [&](const Token& item){ return item.name == name; })) continue;
            result.push_back({token, std::move(name), portuguese, oneCore});
        }
    }
    std::stable_partition(result.begin(), result.end(), [](const Token& t){ return t.portuguese; });
    return result;
}

// SAPI pitch is available through XML only. Treat every user character as text.
std::wstring markup(const wchar_t* text, int pitch) {
    std::wstring out = L"<pitch absmiddle=\"" + std::to_wstring(pitch) + L"\">";
    for (; *text; ++text) {
        switch (*text) {
            case L'<': out += L"&lt;"; break;
            case L'>': out += L"&gt;"; break;
            case L'&': out += L"&amp;"; break;
            default: out += *text >= 32 || *text == L'\n' ? *text : L' ';
        }
    }
    return out + L"</pitch>";
}
void waitVoice(ISpVoice* speaker, size_t maxMs, std::span<const uint8_t> pcm = {}, IStream* output = nullptr) {
    const auto started = GetTickCount64();
    const auto end = started + maxMs;
    try {
        for (;;) {
            ensureActive();
            const HRESULT hr = speaker->WaitUntilDone(30);
            if (hr == S_OK) break;
            check(hr);
            if (GetTickCount64() >= end) throw Failure{L"A voz não terminou no tempo previsto."};
            if (output) {
                STATSTG stats{};
                check(output->Stat(&stats, STATFLAG_NONAME));
                if (stats.cbSize.QuadPart > maxBytes)
                    throw Failure{L"Áudio muito longo. Divida o texto em trechos menores."};
            }
            if (pcm.empty()) {
                SPVOICESTATUS status{};
                if (SUCCEEDED(speaker->GetStatus(&status, nullptr)))
                    level = status.VisemeId == 0 ? 0.0f : 0.55f;
            } else {
                // SpeakStream has no phoneme events. Estimate the meter from
                // the last 30 ms of actual filtered or decoded 48 kHz audio.
                const size_t pos = std::min<size_t>(pcm.size(), (GetTickCount64() - started) * 96);
                const size_t count = std::min<size_t>(pos, 2880);
                double energy = 0.;
                for (size_t i = pos - count; i < pos; i += 2) {
                    int16_t sample;
                    memcpy(&sample, pcm.data() + i, 2);
                    energy += double(sample) * sample;
                }
                level = count ? static_cast<float>(std::min(1., std::sqrt(2. * energy / count) / 6000.)) : 0.f;
            }
        }
        SPVOICESTATUS status{};
        check(speaker->GetStatus(&status, nullptr));
        check(status.hrLastResult, L"Não foi possível concluir a fala.");
        ensureActive();
    } catch (...) {
        speaker->Speak(nullptr, SPF_PURGEBEFORESPEAK, nullptr);
        throw;
    }
}
Bytes synth(const wchar_t* text, const wchar_t* name, int rate, int volume, int pitch, bool playback) {
    auto speaker = create<ISpVoice>(CLSID_SpVoice);
    auto voices = installed(false);
    auto selected = std::find_if(voices.begin(), voices.end(), [&](const Token& t){return !*name || t.name == name;});
    if (selected == voices.end()) throw Failure{L"Voz indisponível. Instale ou selecione uma voz do Windows."};
    check(speaker->SetVoice(selected->token.Get()), L"Não foi possível ativar a voz instalada.");
    check(speaker->SetRate(rate));
    check(speaker->SetVolume(static_cast<USHORT>(volume)));
    ComPtr<IStream> destination;
    ComPtr<ISpStream> stream;
    if (!playback) {
        destination = memory();
        stream = speechStream(destination.Get(), 48000);
        check(speaker->SetOutput(stream.Get(), FALSE), L"Não foi possível preparar a exportação.");
    }
    const auto escaped = markup(text, pitch);
    ensureActive();
    SpeakerGuard guard{playback};
    check(speaker->Speak(escaped.c_str(), SPF_ASYNC | SPF_IS_XML | SPF_PARSE_SAPI, nullptr),
          L"Não foi possível iniciar a fala.");
    waitVoice(speaker.Get(), playback ? 3600000 : 90000, {}, destination.Get());
    if (playback) return {};
    speaker.Reset();
    stream.Reset();
    auto data = readStream(destination.Get());
    if (data.size() % 2) throw Failure{L"A voz devolveu áudio incompleto."};
    return data;
}

struct SpeechEvent : SPEVENT {
    SpeechEvent() : SPEVENT{} {}
    ~SpeechEvent() {
        if (elParamType == SPET_LPARAM_IS_TOKEN || elParamType == SPET_LPARAM_IS_OBJECT) {
            if (lParam) reinterpret_cast<IUnknown*>(lParam)->Release();
        } else if (elParamType == SPET_LPARAM_IS_POINTER || elParamType == SPET_LPARAM_IS_STRING) {
            CoTaskMemFree(reinterpret_cast<void*>(lParam));
        }
    }
};
struct Recognition {
    ComPtr<ISpRecognizer> engine;
    bool oneCore;
};
Recognition recognizer() {
    for (const auto& token : installed(true)) {
        auto engine = create<ISpRecognizer>(token.oneCore ? oneCoreClass(L"SAPI_OneCore.SpInprocRecognizer") : CLSID_SpInprocRecognizer);
        if (SUCCEEDED(engine->SetRecognizer(token.token.Get()))) return {engine, token.oneCore};
    }
    throw Failure{L"Ditado pt-BR indisponível. Instale o recurso de fala Português (Brasil) do Windows ou use a transcrição online."};
}
bool configureGrammar(ISpRecoGrammar* grammar) {
    if (SUCCEEDED(grammar->LoadDictation(nullptr, SPLO_STATIC))) {
        check(grammar->SetDictationState(SPRS_ACTIVE));
        return true;
    }
    // The Windows OneCore pt-BR package may only contain the embedded
    // command recognizer. Keep the limited vocabulary explicit in the UI.
    check(grammar->ResetGrammar(0x416), L"O reconhecedor não oferece comandos em português.");
    SPSTATEHANDLE root = nullptr;
    check(grammar->GetRule(L"Conversa", 1, SPRAF_TopLevel | SPRAF_Dynamic | SPRAF_Active, TRUE, &root));
    for (const auto* phrase : {
        L"oi", L"olá", L"bom dia", L"boa tarde", L"boa noite", L"oi Aura", L"olá Aura",
        L"como vai você", L"tudo bem", L"oi tudo bem", L"quem é você", L"qual é o seu nome",
        L"como você se chama", L"o que você faz", L"o que você sabe fazer", L"ajuda",
        L"como funciona o robô", L"fale sobre o projeto", L"quem criou este robô",
        L"como usar o microfone", L"como conversar com você", L"está muito barulho",
        L"como funciona o tablet", L"como usar a câmera", L"modo apresentação",
        L"o que é o bairro da juventude", L"quais são os cursos", L"quais cursos vocês têm",
        L"como fazer a matrícula", L"qual é o horário", L"qual é o endereço",
        L"qual o telefone", L"como faço minha inscrição", L"tem vagas", L"conte uma piada",
        L"obrigado", L"obrigada", L"muito obrigado", L"tchau", L"até mais" }) {
        check(grammar->AddWordTransition(root, nullptr, phrase, L" ", SPWT_LEXICAL, 1.f, nullptr));
    }
    check(grammar->Commit(0), L"O reconhecimento de frases do CEP está indisponível.");
    check(grammar->SetRuleIdState(1, SPRS_ACTIVE));
    return false;
}
std::wstring transcribe(const Recognition& recognizer, std::span<const uint8_t> pcm, bool modeOnly = false) {
    // Mixing desktop and OneCore token/stream classes can accept input but never
    // dispatch the recognition event to our context. Keep all three in sync.
    auto* engine = recognizer.engine.Get();
    auto source = memory(pcm);
    auto audio = speechStream(source.Get(), micRate, recognizer.oneCore);
    check(engine->SetInput(audio.Get(), FALSE), L"O reconhecedor não aceitou o áudio de 16 kHz.");
    check(engine->SetRecoState(SPRST_INACTIVE));
    ComPtr<ISpRecoContext> context;
    check(engine->CreateRecoContext(&context));
    check(context->SetNotifyWin32Event());
    constexpr ULONGLONG events = SPFEI(SPEI_RECOGNITION) | SPFEI(SPEI_END_SR_STREAM) | SPFEI(SPEI_FALSE_RECOGNITION);
    constexpr auto withPreview = events | SPFEI(SPEI_HYPOTHESIS);
    if (FAILED(context->SetInterest(withPreview, withPreview))) check(context->SetInterest(events, events));
    ComPtr<ISpRecoGrammar> grammar;
    check(context->CreateGrammar(1, &grammar));
    const bool dictation = configureGrammar(grammar.Get());
    if (modeOnly) return dictation ? L"Ditado pt-BR" : L"Frases do CEP";
    check(context->SetContextState(SPCS_ENABLED));
    check(grammar->SetGrammarState(SPGS_ENABLED));
    struct Reset {
        ISpRecognizer* owner;
        ~Reset() { owner->SetRecoState(SPRST_INACTIVE_WITH_PURGE); }
    } reset{engine};
    check(engine->SetRecoState(SPRST_ACTIVE_ALWAYS));
    std::wstring text;
    const auto until = GetTickCount64() + (dictation ? 45000 : 4500);
    for (;;) {
        ensureActive(true);
        if (GetTickCount64() >= until) throw Failure{L"O reconhecimento local demorou demais."};
        const auto status = context->WaitForNotifyEvent(50);
        if (status == S_FALSE) continue;
        check(status);
        for (;;) {
            SpeechEvent event;
            ULONG fetched = 0;
            check(context->GetEvents(1, &event, &fetched));
            if (!fetched) break;
            ensureActive(true);
            if (event.eEventId == SPEI_END_SR_STREAM || (!dictation && event.eEventId == SPEI_FALSE_RECOGNITION)) {
                if (text.empty()) throw Failure{dictation ? L"Nenhuma frase reconhecida. Tente novamente mais perto do microfone."
                    : L"Neste PC, o SAPI reconhece frases do CEP. Tente “quem é você” ou “como funciona o robô”."};
                return text;
            }
            if (event.eEventId == SPEI_FALSE_RECOGNITION) {
                publishPreview(text);
                continue;
            }
            const bool hypothesis = event.eEventId == SPEI_HYPOTHESIS;
            if ((!hypothesis && event.eEventId != SPEI_RECOGNITION) || !event.lParam) continue;
            auto* result = reinterpret_cast<ISpRecoResult*>(event.lParam);
            wchar_t* phrase = nullptr;
            constexpr auto all = static_cast<ULONG>(SP_GETWHOLEPHRASE);
            const auto hr = result->GetText(all, all, TRUE, &phrase, nullptr);
            ComString owner(phrase, CoTaskMemFree);
            if (hypothesis) {
                // An optional hypothesis must never fail or complete a turn.
                publishPreview(text, SUCCEEDED(hr) && phrase ? phrase : L"");
                continue;
            }
            check(hr);
            if (phrase && *phrase) {
                // OneCore embedded engines do not reliably send END_SR_STREAM
                // after a match. Command mode handles one phrase per turn.
                if (!dictation) return phrase;
                if (!text.empty()) text += L' ';
                text += phrase;
            }
            publishPreview(text);
        }
    }
}

HMODULE loadDsp() {
    std::wstring exe(32768, 0);
    const DWORD count = GetModuleFileNameW(nullptr, exe.data(), static_cast<DWORD>(exe.size()));
    if (!count || count >= exe.size()) return nullptr;
    exe.resize(count);
    exe.resize(exe.find_last_of(L"\\/") + 1);
    for (const auto* suffix : { L"rvdsp.dll", L"runtime\\rvdsp.dll" }) {
        const auto file = exe + suffix;
        if (const auto handle = LoadLibraryExW(file.c_str(), nullptr,
                LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32)) return handle;
    }
    return nullptr;
}
class Dsp {
    InputGain gain;
    int flags;
    Library library{loadDsp()};
    decltype(&rv_process) process = library.get<decltype(&rv_process)>("rv_process");
    decltype(&rv_free) release = library.get<decltype(&rv_free)>("rv_free");
    int handle;
    std::array<float, RV_CONFIG> config{};
public:
    explicit Dsp(const float* filters, int options) : flags(options) {
        if (!filters || library.get<decltype(&rv_version)>("rv_version")() != 1)
            throw Failure{L"Verifique os filtros e a versão de rvdsp.dll."};
        std::copy_n(filters, RV_CONFIG, config.begin());
        config[3] = std::min(config[3], 7200.f);
        handle = library.get<decltype(&rv_new)>("rv_new")(micRate);
        if (handle <= 0) throw Failure{L"Não foi possível iniciar o processador de áudio."};
    }
    ~Dsp() { release(handle); }
    bool filter(std::span<int16_t> samples) {
        std::array<float, RV_METRICS> metrics{};
        if (process(handle, samples.data(), samples.data(), static_cast<int>(samples.size()),
                config.data(), metrics.data()) != RV_OK)
            throw Failure{L"Os filtros não são válidos para a captura a 16 kHz."};
        gain.adjust(samples, metrics, config[4], (flags & 4) != 0, (flags & 8) != 0);
        level = std::clamp((metrics[8] + 58.f) / 52.f, 0.f, 1.f);
        return metrics[4] > .5f;
    }
};
constexpr size_t frame = micRate / 50;
struct Capture {
    HWAVEIN device{};
    HANDLE ready = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    std::array<std::array<int16_t,frame>, 6> blocks{};
    std::array<WAVEHDR,6> packets{};
    Capture() = default;
    Capture(const Capture&) = delete;
    ~Capture() {
        if (device) {
            waveInReset(device);
            for (auto& packet : packets) {
                if (packet.dwFlags & WHDR_PREPARED)
                    waveInUnprepareHeader(device, &packet, sizeof(packet));
            }
            waveInClose(device);
        }
        if (ready) CloseHandle(ready);
    }
    void open() {
        auto type = format(micRate);
        if (!ready || waveInOpen(&device, WAVE_MAPPER, &type, reinterpret_cast<DWORD_PTR>(ready),
                                0, CALLBACK_EVENT) != MMSYSERR_NOERROR)
            throw Failure{L"Não foi possível abrir o microfone. Confira o dispositivo e a permissão do Windows."};
        for (size_t i = 0; i < packets.size(); ++i) {
            auto& packet = packets[i];
            packet.lpData = reinterpret_cast<LPSTR>(blocks[i].data());
            packet.dwBufferLength = sizeof(blocks[i]);
            if (waveInPrepareHeader(device, &packet, sizeof(packet)) != MMSYSERR_NOERROR ||
                waveInAddBuffer(device, &packet, sizeof(packet)) != MMSYSERR_NOERROR)
                throw Failure{L"Não foi possível preparar o microfone."};
        }
        ensureActive();
        if (waveInStart(device) != MMSYSERR_NOERROR) throw Failure{L"Falha ao iniciar a gravação."};
    }
};
Bytes capture(int options, const float* filters) {
    const bool automatic = (options & 1) != 0;
    if (options & 2) {
        const auto previous = speakerEnded.load();
        while (previous && GetTickCount64() - previous < 250) {
            ensureActive();
            Sleep(10);
        }
    }
    Dsp dsp(filters, options);
    std::array<int16_t,frame> silence{};
    dsp.filter(silence); // validate parameters before opening the input
    ensureActive();
    Capture source;
    source.open();
    Bytes pcm;
    pcm.reserve(micRate * 6);
    size_t next = 0, voiceFrames = 0, quietFrames = 0;
    const auto start = GetTickCount64();
    auto lastInput = start;
    int maxAmplitude = 0;
    constexpr auto maxLength = micRate * 2 * 45;
    while (pcm.size() < maxLength) {
        ensureActive(true);
        const auto now = GetTickCount64();
        const bool done = state == finishing || now - start >= 45000 ||
            (automatic && voiceFrames >= 4 && quietFrames >= 45);
        if (done && waveInReset(source.device) != MMSYSERR_NOERROR)
            throw Failure{L"Falha ao encerrar o microfone."};
        if (!done && WaitForSingleObject(source.ready, 25) == WAIT_FAILED)
            throw Failure{L"Falha ao aguardar dados de áudio."};
        for (size_t n = 0; n < source.packets.size() && pcm.size() < maxLength; ++n) {
            auto& packet = source.packets[next];
            if (!(packet.dwFlags & WHDR_DONE)) break;
            const auto length = packet.dwBytesRecorded;
            if (length > packet.dwBufferLength || (length % 2)) throw Failure{L"Captura de áudio inválida."};
            if (length) {
                lastInput = GetTickCount64();
                if (dsp.filter(std::span(source.blocks[next]).first(length / 2))) {
                    ++voiceFrames;
                    quietFrames = 0;
                } else ++quietFrames;
                if (maxAmplitude < 8) {
                    for (auto value : std::span(source.blocks[next]).first(length / 2))
                        maxAmplitude = std::max(maxAmplitude, std::abs(static_cast<int>(value)));
                }
                const auto* bytes = reinterpret_cast<const uint8_t*>(source.blocks[next].data());
                pcm.insert(pcm.end(), bytes, bytes + length);
            }
            if (!done && waveInAddBuffer(source.device, &packet, sizeof(packet)) != MMSYSERR_NOERROR)
                throw Failure{L"Microfone desconectado durante a captura."};
            next = (next + 1) % source.packets.size();
        }
        if (done) break;
        if (GetTickCount64() - lastInput > 2500) throw Failure{L"O microfone deixou de enviar áudio."};
        if (automatic && voiceFrames < 4 && now - start > 8000)
            throw Failure{L"Não detectei fala. Confira o volume do microfone."};
    }
    ensureActive(true);
    level = 0;
    if (pcm.size() < frame * 4) throw Failure{L"Gravação muito curta. Fale antes de enviar."};
    if (maxAmplitude < 8) throw Failure{L"Recebi silêncio. Confira o microfone e os filtros."};
    return pcm;
}
void play(std::span<const uint8_t> pcm) {
    auto data = memory(pcm);
    auto stream = speechStream(data.Get(), 48000);
    auto voice = create<ISpVoice>(CLSID_SpVoice);
    ensureActive();
    SpeakerGuard guard{true};
    check(voice->SpeakStream(stream.Get(), SPF_ASYNC, nullptr), L"Não foi possível iniciar o alto-falante.");
    waitVoice(voice.Get(), pcm.size() / 96 + 10000, pcm);
}
struct Reply {
    void* bytes;
    size_t size;
    wchar_t message[256];
    // The ABI returns a single CoTaskMem allocation, released by Rust's Reply.
    uint8_t* allocate(size_t n) {
        if (n > maxBytes) throw Failure{L"Resposta de voz acima de 128 MiB."};
        bytes = CoTaskMemAlloc(n);
        if (!bytes) throw Failure{L"Memória insuficiente para o áudio."};
        size = n;
        return static_cast<uint8_t*>(bytes);
    }
    int copy(const void* src, size_t n) {
        if (n) memcpy(allocate(n), src, n);
        return 0;
    }
    int wave(std::span<const uint8_t> pcm, DWORD rate) {
        constexpr size_t header = 44;
        if (pcm.empty() || pcm.size() % 2 || pcm.size() > maxBytes - header)
            throw Failure{L"Comprimento de áudio inválido."};
        // Write the PCM directly after the header, without a temporary WAV vector.
        const auto type = format(rate);
        static_assert(sizeof(WAVEFORMATEX) >= 16);
        auto* file = allocate(header + pcm.size());
        auto dword = [&](size_t pos, DWORD n) { memcpy(file + pos, &n, sizeof(n)); };
        memcpy(file, "RIFF", 4);
        dword(4, static_cast<DWORD>(size - 8));
        memcpy(file + 8, "WAVEfmt ", 8);
        dword(16, 16);
        memcpy(file + 20, &type, 16);
        memcpy(file + 36, "data", 4);
        dword(40, static_cast<DWORD>(pcm.size()));
        memcpy(file + header, pcm.data(), pcm.size());
        return 0;
    }
    int send(const Bytes& bytesIn) { return copy(bytesIn.data(), bytesIn.size()); }
    int send(const std::wstring& text) { return copy(text.data(), text.size() * sizeof(wchar_t)); }
};
static_assert(sizeof(Reply) == 528 && offsetof(Reply, message) == 16);
} // namespace

// C ABI x64. Rust owns the arguments and Reply. The native allocation remains
// valid until rv_voice_release; no worker or COM object retains a Rust pointer.
extern "C" void rv_voice_release(void* bytes) noexcept { CoTaskMemFree(bytes); }
extern "C" float rv_voice_level() noexcept { return level.load(); }
// Capacity and returned length count UTF-16 units, excluding any terminator.
extern "C" size_t rv_voice_interim(wchar_t* output, size_t capacity) noexcept {
    if (!output || !capacity) return 0;
    AcquireSRWLockShared(&previewLock);
    const size_t count = state.load() != cancelled && previewSize <= capacity ? previewSize : 0;
    if (count) memcpy(output, preview.data(), count * sizeof(wchar_t));
    ReleaseSRWLockShared(&previewLock);
    return count;
}
extern "C" void rv_voice_signal(int discard) noexcept {
    State expected = active;
    if (!state.compare_exchange_strong(expected, discard ? cancelled : finishing)
        && discard && expected == finishing) state.compare_exchange_strong(expected, cancelled);
}
extern "C" int rv_voice_job(int job, const wchar_t* text, const wchar_t* voice, int rate, int volume,
                           int pitch, int fx, int options, const uint8_t* bytes, size_t count,
                           const float* filters, Reply* result) noexcept {
    if (!result || !text || !voice || !bytes) return -1;
    try {
        Apartment apartment;
        if (job == 0) {
            std::wstring names;
            for (const auto& item : installed(false)) {
                auto speaker = create<ISpVoice>(CLSID_SpVoice);
                if (SUCCEEDED(speaker->SetVoice(item.token.Get()))) names += item.name + L"\n";
            }
            return result->send(names);
        }
        Activity operation;
        if (fx < 0 || fx > 4) throw Failure{L"Efeito de voz inválido."};
        const auto effect = static_cast<Effect>(fx);
        switch (job) {
            case 1: case 2: case 3: {
                const bool direct = job == 1 && effect == Effect::natural;
                auto pcm = synth(text, voice, rate, volume, pitch, direct);
                if (direct) return 0;
                applyEffect(pcm, effect);
                if (job == 1) { play(pcm); return 0; }
                if (job == 2) return result->wave(pcm, 48000);
                return result->send(Media{}.encode(pcm));
            }
            case 4: case 5: {
                Recognition engine{};
                if (job == 4) engine = recognizer();
                auto pcm = capture(options, filters);
                if (job == 5) return result->wave(pcm, micRate);
                ensureActive(true);
                pcm.resize(pcm.size() + micRate * 2, 0); // finish the last phrase after a manual stop
                return result->send(transcribe(engine, pcm));
            }
            case 6: case 7: case 11: case 12: {
                if (volume < 0 || volume > 100) throw Failure{L"Volume fora do intervalo."};
                auto pcm = Media{}.decode({bytes, count});
                // A validated natural MP3 can be saved without a lossy second encode.
                if (job == 12 && volume == 100 && effect == Effect::natural &&
                    count >= 4 && memcmp(bytes, "RIFF", 4))
                    return result->copy(bytes, count);
                if (volume == 0) {
                    std::fill(pcm.begin(), pcm.end(), uint8_t{0});
                } else {
                    applyEffect(pcm, effect);
                    // Scale after compression and clipping so every effect respects the final volume.
                    if (volume < 100) {
                        for (size_t offset = 0; offset + 1 < pcm.size(); offset += 2) {
                            if ((offset & 8191) == 0) ensureActive();
                            int16_t sample;
                            memcpy(&sample, pcm.data() + offset, sizeof(sample));
                            sample = static_cast<int16_t>(sample * volume / 100);
                            memcpy(pcm.data() + offset, &sample, sizeof(sample));
                        }
                    }
                }
                if (job == 7) return result->send(pcm);
                if (job == 11) return result->wave(pcm, 48000);
                if (job == 12) return result->send(Media{}.encode(pcm));
                play(pcm);
                return 0;
            }
            case 8: {
                auto engine = recognizer();
                return result->send(transcribe(engine, {bytes, count}));
            }
            case 9: {
                auto engine = recognizer();
                std::array<uint8_t, 3200> silence{};
                return result->send(transcribe(engine, silence, true));
            }
            case 10: {
                // Exercise the exact microphone signal path with supplied PCM.
                if (!count || count % 2 || count > 2 * micRate * 45)
                    throw Failure{L"PCM de teste inválido."};
                Dsp dsp(filters, options);
                Samples samples(count / 2);
                memcpy(samples.data(), bytes, count);
                for (size_t pos = 0; pos < samples.size(); pos += frame) {
                    ensureActive();
                    dsp.filter(std::span(samples).subspan(pos, std::min(frame, samples.size() - pos)));
                }
                return result->copy(samples.data(), count);
            }
            default: throw Failure{L"Operação de voz inválida."};
        }
    } catch (const Failure& e) {
        if (FAILED(e.hr)) swprintf_s(result->message, L"%s (0x%08lX)", e.text, static_cast<unsigned long>(e.hr));
        else wcscpy_s(result->message, e.text);
    } catch (...) {
        wcscpy_s(result->message, L"Falha inesperada no módulo de voz.");
    }
    return -1;
}
