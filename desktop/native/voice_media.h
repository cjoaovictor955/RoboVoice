#pragma once
// Included inside voice.cpp. Resolve optional Media Foundation components on
// demand so that Windows N can still run SAPI, PCM recording and WAV export.
class Media {
    Library plat{LoadLibraryExW(L"mfplat.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32)};
    Library rw{LoadLibraryExW(L"mfreadwrite.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32)};
    decltype(&MFShutdown) shutdown = plat.get<decltype(&MFShutdown)>("MFShutdown");
public:
    Media() {
        check(plat.get<decltype(&MFStartup)>("MFStartup")(MF_VERSION, MFSTARTUP_LITE),
              L"Ative os Recursos de Mídia do Windows para usar MP3.");
    }
    ~Media() { shutdown(); }

    ComPtr<IMFByteStream> wrap(IStream* stream) const {
        ComPtr<IMFByteStream> bytes;
        check(plat.get<decltype(&MFCreateMFByteStreamOnStream)>("MFCreateMFByteStreamOnStream")(stream, &bytes));
        return bytes;
    }
    ComPtr<IMFMediaType> type(REFGUID codec) const {
        ComPtr<IMFMediaType> t;
        check(plat.get<decltype(&MFCreateMediaType)>("MFCreateMediaType")(&t));
        check(t->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio));
        check(t->SetGUID(MF_MT_SUBTYPE, codec));
        check(t->SetUINT32(MF_MT_AUDIO_NUM_CHANNELS, 1));
        check(t->SetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, 48000));
        const bool pcm = codec == MFAudioFormat_PCM;
        check(t->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND, pcm ? 96000 : 16000));
        if (pcm) {
            check(t->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, 16));
            check(t->SetUINT32(MF_MT_AUDIO_BLOCK_ALIGNMENT, 2));
        }
        return t;
    }

    Bytes encode(std::span<const uint8_t> pcm) const {
        auto stream = memory();
        auto target = wrap(stream.Get());
        ComPtr<IMFAttributes> attrs;
        check(plat.get<decltype(&MFCreateAttributes)>("MFCreateAttributes")(&attrs, 2));
        check(attrs->SetGUID(MF_TRANSCODE_CONTAINERTYPE, MFTranscodeContainerType_MP3));
        check(attrs->SetUINT32(MF_SINK_WRITER_DISABLE_THROTTLING, TRUE));
        ComPtr<IMFSinkWriter> writer;
        check(rw.get<decltype(&MFCreateSinkWriterFromURL)>("MFCreateSinkWriterFromURL")(
            nullptr, target.Get(), attrs.Get(), &writer), L"O Windows não conseguiu iniciar o codificador MP3.");
        const auto pcmType = type(MFAudioFormat_PCM);
        const auto mp3Type = type(MFAudioFormat_MP3);
        DWORD track = 0;
        check(writer->AddStream(mp3Type.Get(), &track), L"O formato MP3 não está disponível neste Windows.");
        check(writer->SetInputMediaType(track, pcmType.Get(), nullptr), L"Não foi possível ativar o codificador MP3.");
        check(writer->BeginWriting());
        auto createBuffer = plat.get<decltype(&MFCreateMemoryBuffer)>("MFCreateMemoryBuffer");
        auto createSample = plat.get<decltype(&MFCreateSample)>("MFCreateSample");
        for (size_t start = 0; start < pcm.size();) {
            ensureActive();
            const DWORD len = static_cast<DWORD>(std::min<size_t>(9600, pcm.size() - start));
            ComPtr<IMFMediaBuffer> buffer;
            check(createBuffer(len, &buffer));
            BYTE* bytes = nullptr;
            check(buffer->Lock(&bytes, nullptr, nullptr));
            memcpy(bytes, pcm.data() + start, len);
            check(buffer->Unlock());
            check(buffer->SetCurrentLength(len));
            ComPtr<IMFSample> sample;
            check(createSample(&sample));
            check(sample->AddBuffer(buffer.Get()));
            check(sample->SetSampleTime(static_cast<LONGLONG>(start) * 10000000 / 96000));
            check(sample->SetSampleDuration(static_cast<LONGLONG>(len) * 10000000 / 96000));
            check(writer->WriteSample(track, sample.Get()));
            start += len;
        }
        check(writer->Finalize(), L"Falha ao finalizar o MP3.");
        writer.Reset();
        target.Reset();
        return readStream(stream.Get());
    }

    Bytes decode(std::span<const uint8_t> audio) const {
        const bool wave = audio.size() >= 44 && !memcmp(audio.data(), "RIFF", 4) && !memcmp(audio.data() + 8, "WAVE", 4);
        const bool mp3 = audio.size() >= 4 && (!memcmp(audio.data(), "ID3", 3)
                        || (audio[0] == 0xff && (audio[1] & 0xe0) == 0xe0));
        if (!wave && !mp3) throw Failure{L"O serviço não retornou um arquivo WAV ou MP3."};
        auto stream = memory(audio);
        auto source = wrap(stream.Get());
        ComPtr<IMFSourceReader> reader;
        check(rw.get<decltype(&MFCreateSourceReaderFromByteStream)>("MFCreateSourceReaderFromByteStream")(
            source.Get(), nullptr, &reader), L"Formato de áudio inválido ou não suportado.");
        auto pcm = type(MFAudioFormat_PCM);
        constexpr DWORD track = static_cast<DWORD>(MF_SOURCE_READER_FIRST_AUDIO_STREAM);
        check(reader->SetCurrentMediaType(track, nullptr, pcm.Get()), L"Não foi possível converter o áudio para PCM.");
        Bytes out;
        for (size_t n = 0; n < 100000; ++n) {
            ensureActive();
            DWORD flags = 0;
            ComPtr<IMFSample> sample;
            check(reader->ReadSample(track, 0, nullptr, &flags, nullptr, &sample));
            if (flags & (MF_SOURCE_READERF_ERROR | MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED))
                throw Failure{L"Formato inválido durante a leitura do áudio."};
            if (sample) {
                ComPtr<IMFMediaBuffer> buffer;
                check(sample->ConvertToContiguousBuffer(&buffer));
                DWORD size = 0;
                check(buffer->GetCurrentLength(&size));
                if (size > maxBytes - out.size()) throw Failure{L"Áudio muito longo para reprodução."};
                const size_t offset = out.size();
                out.resize(offset + size);
                if (size) {
                    BYTE* bytes = nullptr;
                    check(buffer->Lock(&bytes, nullptr, nullptr));
                    memcpy(out.data() + offset, bytes, size);
                    check(buffer->Unlock());
                }
            }
            if (flags & MF_SOURCE_READERF_ENDOFSTREAM) {
                if (out.empty() || out.size() % 2) break;
                return out;
            }
        }
        throw Failure{L"O áudio está vazio ou incompleto."};
    }
};
