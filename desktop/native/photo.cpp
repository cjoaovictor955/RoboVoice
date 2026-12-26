// A single local video frame, requested by the user. No preview, audio, files or network.
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mferror.h>
#include <mfreadwrite.h>
#include <wrl/client.h>
#include <algorithm>
#include <atomic>
#include <bit>
#include <cstdint>

namespace {
using Microsoft::WRL::ComPtr;
using std::uint32_t;
using std::uint8_t;

enum Result : int { ok, noMedia, missing, denied, busy, timedOut, invalidFrame, failed };
constexpr uint32_t maxEdge = 1280;
constexpr DWORD video = static_cast<DWORD>(MF_SOURCE_READER_FIRST_VIDEO_STREAM);

void check(HRESULT hr, Result error = failed) {
    if (SUCCEEDED(hr)) return;
    if (hr == E_ACCESSDENIED) throw denied;
    if (hr == HRESULT_FROM_WIN32(ERROR_SHARING_VIOLATION) || hr == HRESULT_FROM_WIN32(ERROR_BUSY)) throw busy;
    throw error;
}

struct ComApartment {
    ComApartment() { check(CoInitializeEx(nullptr, COINIT_MULTITHREADED)); }
    ~ComApartment() { CoUninitialize(); }
    ComApartment(const ComApartment&) = delete;
};

// Load optional Windows components only on explicit capture, including on Windows N.
class Library {
    HMODULE module;
public:
    explicit Library(const wchar_t* name) : module(LoadLibraryExW(name, nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32)) {
        if (!module) throw noMedia;
    }
    Library(const Library&) = delete;
    ~Library() { FreeLibrary(module); }

    template<class T> T symbol(const char* name) const {
        const auto proc = GetProcAddress(module, name);
        if (!proc) throw noMedia;
        return std::bit_cast<T>(proc);
    }
};

struct Media {
    Library platform{L"mfplat.dll"};
    Library devices{L"mf.dll"};
    Library reader{L"mfreadwrite.dll"};
    decltype(&MFShutdown) shutdown = platform.symbol<decltype(&MFShutdown)>("MFShutdown");
    decltype(&MFCreateAttributes) attributes = platform.symbol<decltype(&MFCreateAttributes)>("MFCreateAttributes");
    decltype(&MFCreateMediaType) makeType = platform.symbol<decltype(&MFCreateMediaType)>("MFCreateMediaType");
    decltype(&MFEnumDeviceSources) enumerate = devices.symbol<decltype(&MFEnumDeviceSources)>("MFEnumDeviceSources");
    decltype(&MFCreateSourceReaderFromMediaSource) open =
        reader.symbol<decltype(&MFCreateSourceReaderFromMediaSource)>("MFCreateSourceReaderFromMediaSource");
    Media() {
        check(platform.symbol<decltype(&MFStartup)>("MFStartup")(MF_VERSION, MFSTARTUP_LITE), noMedia);
    }
    ~Media() { shutdown(); }
};

struct Cameras {
    IMFActivate** array = nullptr;
    UINT32 count = 0;
    ComPtr<IMFMediaSource> source;
    Cameras() = default;
    Cameras(const Cameras&) = delete;
    ~Cameras() {
        if (source) {
            source->Shutdown();
            source.Reset();
        }
        if (array) {
            for (UINT32 i = 0; i < count; ++i) if (array[i]) array[i]->Release();
            CoTaskMemFree(array);
        }
    }
};

// At most one read is outstanding. The reader owns an independent COM reference
// so a late callback cannot touch the worker stack or the Rust output buffer.
class OneFrame final : public IMFSourceReaderCallback {
    std::atomic<ULONG> references{1};
    HANDLE ready = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    SRWLOCK lock = SRWLOCK_INIT;
    ComPtr<IMFSample> frame;
    HRESULT result = E_PENDING;
    ~OneFrame() { if (ready) CloseHandle(ready); }
public:
    OneFrame() { if (!ready) throw failed; }
    STDMETHODIMP QueryInterface(REFIID iid, void** out) override {
        if (!out) return E_POINTER;
        *out = nullptr;
        if (iid != __uuidof(IUnknown) && iid != __uuidof(IMFSourceReaderCallback)) return E_NOINTERFACE;
        *out = static_cast<IMFSourceReaderCallback*>(this);
        AddRef();
        return S_OK;
    }
    STDMETHODIMP_(ULONG) AddRef() override { return ++references; }
    STDMETHODIMP_(ULONG) Release() override {
        const ULONG left = --references;
        if (!left) delete this;
        return left;
    }
    STDMETHODIMP OnReadSample(HRESULT hr, DWORD, DWORD flags, LONGLONG, IMFSample* sample) override {
        if (SUCCEEDED(hr) && (flags & (MF_SOURCE_READERF_ERROR | MF_SOURCE_READERF_ENDOFSTREAM))) hr = E_FAIL;
        ComPtr<IMFSample> current(sample);
        AcquireSRWLockExclusive(&lock);
        result = hr;
        frame.Swap(current);
        ReleaseSRWLockExclusive(&lock);
        SetEvent(ready);
        return S_OK;
    }
    STDMETHODIMP OnEvent(DWORD, IMFMediaEvent*) override { return S_OK; }
    STDMETHODIMP OnFlush(DWORD) override { return S_OK; }

    ComPtr<IMFSample> take(DWORD timeout) {
        const DWORD status = WaitForSingleObject(ready, timeout);
        if (status != WAIT_OBJECT_0) throw status == WAIT_TIMEOUT ? timedOut : failed;
        ComPtr<IMFSample> sample;
        AcquireSRWLockExclusive(&lock);
        const HRESULT hr = result;
        frame.Swap(sample);
        ReleaseSRWLockExclusive(&lock);
        check(hr);
        return sample;
    }
};
} // namespace

// Convert the *logical* top row first, including padded and bottom-up RGB32
// surfaces. Only this pure routine is called from the synthetic Rust tests.
extern "C" int rv_photo_convert(const uint8_t* src, uint32_t length, uint32_t top, int32_t step,
                               uint32_t width, uint32_t height, uint8_t* rgba, uint32_t capacity,
                               uint32_t* outWidth, uint32_t* outHeight) noexcept {
    if (!src || !rgba || !outWidth || !outHeight || !width || !height ||
        width > 8192 || height > 8192 || !step) return invalidFrame;
    const int64_t pitch = step;
    const int64_t line = static_cast<int64_t>(width) * 4;
    const int64_t first = top;
    const int64_t last = first + (height - 1) * pitch;
    if ((pitch < 0 ? -pitch : pitch) < line || std::min(first, last) < 0 ||
        std::max(first, last) + line > length) return invalidFrame;
    const uint32_t denominator = std::max({maxEdge, width, height});
    const uint32_t w = std::max(1u, width * maxEdge / denominator);
    const uint32_t h = std::max(1u, height * maxEdge / denominator);
    if (w * h * 4 > capacity) return invalidFrame;
    for (uint32_t y = 0; y < h; ++y) {
        const auto* row = src + (first + (y * height / h) * pitch);
        for (uint32_t x = 0; x < w; ++x) {
            const auto* bgr = row + (x * width / w) * 4;
            auto* pixel = rgba + (y * w + x) * 4;
            pixel[0] = bgr[2];
            pixel[1] = bgr[1];
            pixel[2] = bgr[0];
            pixel[3] = 255;
        }
    }
    *outWidth = w;
    *outHeight = h;
    return ok;
}

namespace {
int copyFrame(IMFSourceReader* reader, IMFSample* sample, uint8_t* rgba, uint32_t capacity,
              uint32_t* outWidth, uint32_t* outHeight) {
    ComPtr<IMFMediaType> type;
    check(reader->GetCurrentMediaType(video, &type), invalidFrame);
    GUID subtype{};
    check(type->GetGUID(MF_MT_SUBTYPE, &subtype), invalidFrame);
    if (subtype != MFVideoFormat_RGB32) throw invalidFrame;
    UINT32 width = 0, height = 0;
    check(MFGetAttributeSize(type.Get(), MF_MT_FRAME_SIZE, &width, &height), invalidFrame);
    if (!width || !height || width > 8192 || height > 8192) throw invalidFrame;
    ComPtr<IMFMediaBuffer> buffer;
    check(sample->ConvertToContiguousBuffer(&buffer), invalidFrame);
    ComPtr<IMF2DBuffer2> surface;
    BYTE* start = nullptr;
    DWORD length = 0;
    if (SUCCEEDED(buffer.As(&surface))) {
        BYTE* scan = nullptr;
        LONG stride = 0;
        check(surface->Lock2DSize(MF2DBuffer_LockFlags_Read, &scan, &stride, &start, &length), invalidFrame);
        const auto top = reinterpret_cast<uintptr_t>(scan) - reinterpret_cast<uintptr_t>(start);
        // rv_photo_convert is noexcept. No throwing operation before the matching unlock.
        const int code = top < length ? rv_photo_convert(start, length, static_cast<uint32_t>(top),
            stride, width, height, rgba, capacity, outWidth, outHeight) : invalidFrame;
        check(surface->Unlock2D(), invalidFrame);
        return code;
    }
    UINT32 strideBits = 0;
    // Generic contiguous RGB32 buffers use the media type's signed stride.
    const LONG stride = SUCCEEDED(type->GetUINT32(MF_MT_DEFAULT_STRIDE, &strideBits))
        ? std::bit_cast<LONG>(strideBits) : -static_cast<LONG>(width * 4);
    const auto top = stride < 0 ? -static_cast<int64_t>(stride) * (height - 1) : 0;
    check(buffer->Lock(&start, nullptr, &length), invalidFrame);
    const int code = top < length ? rv_photo_convert(start, length, static_cast<uint32_t>(top),
        stride, width, height, rgba, capacity, outWidth, outHeight) : invalidFrame;
    check(buffer->Unlock(), invalidFrame);
    return code;
}
} // namespace

extern "C" int rv_photo_capture(uint8_t* rgba, uint32_t capacity, uint32_t* width, uint32_t* height) noexcept {
    if (!rgba || !width || !height || !capacity) return invalidFrame;
    try {
        ComApartment apartment;
        Media media;
        ComPtr<IMFAttributes> devices;
        check(media.attributes(&devices, 1));
        check(devices->SetGUID(MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE, MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_GUID));
        Cameras cameras;
        check(media.enumerate(devices.Get(), &cameras.array, &cameras.count));
        if (!cameras.count || !cameras.array || !cameras.array[0]) return missing;
        // Activate exactly one device. Do not open additional cameras on failure.
        check(cameras.array[0]->ActivateObject(IID_PPV_ARGS(&cameras.source)), busy);
        ComPtr<OneFrame> callback;
        callback.Attach(new OneFrame());
        ComPtr<IMFAttributes> options;
        check(media.attributes(&options, 3));
        check(options->SetUnknown(MF_SOURCE_READER_ASYNC_CALLBACK, callback.Get()));
        check(options->SetUINT32(MF_SOURCE_READER_ENABLE_VIDEO_PROCESSING, TRUE));
        check(options->SetUINT32(MF_SOURCE_READER_DISCONNECT_MEDIASOURCE_ON_SHUTDOWN, TRUE));
        ComPtr<IMFSourceReader> reader;
        check(media.open(cameras.source.Get(), options.Get(), &reader), busy);
        check(reader->SetStreamSelection(static_cast<DWORD>(MF_SOURCE_READER_ALL_STREAMS), FALSE));
        check(reader->SetStreamSelection(video, TRUE));
        ComPtr<IMFMediaType> rgb;
        check(media.makeType(&rgb));
        check(rgb->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video));
        check(rgb->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_RGB32));
        check(reader->SetCurrentMediaType(video, nullptr, rgb.Get()), invalidFrame);

        const ULONGLONG deadline = GetTickCount64() + 6500;
        for (int attempt = 0; attempt < 32; ++attempt) {
            const ULONGLONG now = GetTickCount64();
            if (now >= deadline) break;
            check(reader->ReadSample(video, 0, nullptr, nullptr, nullptr, nullptr));
            // A stream tick can arrive without a sample. Wait for the next frame
            // within the same total deadline instead of restarting the timeout.
            auto sample = callback->take(static_cast<DWORD>(deadline - now));
            if (sample) return copyFrame(reader.Get(), sample.Get(), rgba, capacity, width, height);
        }
        return timedOut;
    } catch (Result code) {
        return code;
    } catch (...) {
        return failed;
    }
}
