import express from "express";
import multer from "multer";
import os from "node:os";
import path from "path";
import dotenv from "dotenv";
import { getNodeAudioCore } from "./server/nodeAudioCore";
import { installDesktop, reportDesktopStart } from "./desktop/server.mjs";
import {
  GROQ_ENGLISH_MODEL,
  GROQ_MAX_TOTAL_CHARS,
  GROQ_MODELS,
  countCharacters,
  isGroqModelSupported,
  isGroqVoiceCompatible,
  splitGroqSpeechText,
} from "./src/utils/groqConfig";
import {
  GroqUpstreamError,
  fetchGroqSpeechChunk,
  mergeWavBuffers,
  validateGroqAccess,
} from "./server/groqTts";
import {
  generateGroqVoiceReply,
  transcribeGroqRecording,
} from "./server/groqVoiceChat";
import { AIChatUpstreamError, generateAIChatReply } from "./server/aiChat";
import { WebSearchUpstreamError, searchBraveWeb } from "./server/webSearch";
import { formatServerAddress, resolveServerHost } from "./server/serverConfig";
import { readServerCapabilities } from "./server/providerStatus";
import {
  createProjectSourceZipBuffer,
  createProjectArchivePlan,
  prepareLatestPortableBuild,
  saveProjectSourceZipToDirectory,
} from "./server/projectArchive";
import {
  GROQ_TRANSCRIPTION_MODEL,
  isGroqChatModelSupported,
  isGroqTranscriptionModelSupported,
  normalizeGroqChatMessages,
} from "./src/utils/groqChatConfig";
import {
  AZURE_DEFAULT_REGION,
  AZURE_DEFAULT_VOICE,
  buildAzureSsml,
  isAzureRegionValid,
  isAzureVoiceSupported,
  normalizeAzureRegion,
} from "./src/utils/azureSpeech";
import { isElevenLabsModelSupported } from "./src/utils/ttsService";
import {
  getAIProvider,
  isAIModelSupported,
  isAIProviderId,
} from "./src/utils/aiProviders";

const desktop = process.env.ROBOVOICE_PC === "1";
if (!desktop) {
  dotenv.config({ path: path.resolve(process.cwd(), ".env.local"), quiet: true });
  dotenv.config({ path: path.resolve(process.cwd(), ".env"), quiet: true });
}

function resolveApiKey(providedKey: unknown, environmentKey: string | undefined): string {
  if (typeof providedKey === "string" && providedKey.trim()) return providedKey.trim();
  return environmentKey?.trim() || "";
}

function isRecordLike(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const MAX_EXTERNAL_TTS_INPUT_CHARS = 4_096;
const MAX_EXTERNAL_TTS_AUDIO_BYTES = 25 * 1024 * 1024;
const OPENAI_TTS_MODELS = new Set(["tts-1", "tts-1-hd"]);
const OPENAI_TTS_VOICES = new Set(["alloy", "nova", "shimmer", "echo", "onyx", "fable"]);
const PROJECT_DOWNLOAD_REQUEST_ID_PATTERN = /^[a-z0-9-]{12,80}$/iu;
const PROJECT_DOWNLOAD_STATUS_TTL_MS = 10 * 60 * 1_000;
const PROJECT_DOWNLOAD_STATUS_LIMIT = 100;

type ProjectDownloadStatus = {
  state: "preparing" | "streaming" | "complete" | "error";
  updatedAt: number;
  filename?: string;
  revision?: string;
  version?: string;
  generatedAt?: string;
  error?: string;
};

const projectDownloadStatuses = new Map<string, ProjectDownloadStatus>();

function pruneProjectDownloadStatuses(now = Date.now()): void {
  for (const [requestId, status] of projectDownloadStatuses) {
    if (now - status.updatedAt > PROJECT_DOWNLOAD_STATUS_TTL_MS) {
      projectDownloadStatuses.delete(requestId);
    }
  }

  while (projectDownloadStatuses.size > PROJECT_DOWNLOAD_STATUS_LIMIT) {
    const oldestRequestId = projectDownloadStatuses.keys().next().value as string | undefined;
    if (!oldestRequestId) break;
    projectDownloadStatuses.delete(oldestRequestId);
  }
}

function updateProjectDownloadStatus(
  requestId: string | null,
  status: Omit<ProjectDownloadStatus, "updatedAt">,
): void {
  if (!requestId) return;
  pruneProjectDownloadStatuses();
  projectDownloadStatuses.delete(requestId);
  projectDownloadStatuses.set(requestId, { ...status, updatedAt: Date.now() });
}

function normalizeProjectDownloadRequestId(value: unknown): string | null {
  return typeof value === "string" && PROJECT_DOWNLOAD_REQUEST_ID_PATTERN.test(value) ? value : null;
}

function isLoopbackRequest(req: express.Request): boolean {
  const address = req.socket.remoteAddress || "";
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

async function sendExternalTtsUpstreamError(
  res: express.Response,
  provider: "OpenAI" | "ElevenLabs" | "Azure",
  response: Response,
): Promise<express.Response> {
  const providerWithArticle = provider === "Azure" ? "do Azure Speech" : `da ${provider}`;
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) res.set("Retry-After", retryAfter);
  try {
    await response.body?.cancel();
  } catch {
    // A resposta de erro já será descartada; falhas ao cancelar o fluxo não mudam a orientação ao usuário.
  }

  if (response.status === 401) {
    return res.status(401).json({
      error: `A chave ${providerWithArticle} é inválida ou foi revogada.`,
      code: `${provider.toLowerCase()}_invalid_api_key`,
    });
  }
  if (response.status === 403) {
    return res.status(403).json({
      error: `A conta ${providerWithArticle} não tem permissão para usar esta voz ou modelo.`,
      code: `${provider.toLowerCase()}_access_denied`,
    });
  }
  if (response.status === 429) {
    return res.status(429).json({
      error: `O limite de uso ${providerWithArticle} foi atingido. Aguarde e tente novamente.`,
      code: `${provider.toLowerCase()}_rate_limit`,
    });
  }
  if (response.status >= 400 && response.status < 500) {
    return res.status(400).json({
      error: `A ${provider} rejeitou a configuração de voz enviada. Revise o modelo e a voz.`,
      code: `${provider.toLowerCase()}_invalid_request`,
    });
  }
  return res.status(502).json({
    error: `O serviço da ${provider} está indisponível no momento. Tente novamente.`,
    code: `${provider.toLowerCase()}_unavailable`,
  });
}

async function readLimitedAudioResponse(response: Response): Promise<Buffer | null> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_EXTERNAL_TTS_AUDIO_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  if (!response.body) return Buffer.alloc(0);

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let byteLength = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    byteLength += value.byteLength;
    if (byteLength > MAX_EXTERNAL_TTS_AUDIO_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, byteLength);
}

function isExpectedExternalAudioResponse(response: Response, byteLength: number): boolean {
  const contentType = response.headers.get("content-type")?.toLowerCase() || "";
  return byteLength > 0
    && byteLength <= MAX_EXTERNAL_TTS_AUDIO_BYTES
    && (contentType.startsWith("audio/") || contentType.startsWith("application/octet-stream"));
}

function sendGroqError(res: express.Response, error: unknown) {
  if (res.destroyed || res.headersSent) return res;
  if (error instanceof GroqUpstreamError) {
    if (error.retryAfter) res.set("Retry-After", error.retryAfter);
    return res.status(error.status).json({
      error: error.message,
      code: error.code,
      ...(error.actionUrl ? { actionUrl: error.actionUrl } : {}),
    });
  }

  console.error("Falha interna no serviço de voz do Groq:", error);
  return res.status(500).json({
    error: "O serviço de voz encontrou um erro interno. Tente novamente.",
    code: "groq_internal_error",
  });
}

function sendAIChatError(res: express.Response, error: unknown) {
  if (res.destroyed || res.headersSent) return res;
  if (error instanceof AIChatUpstreamError) {
    if (error.retryAfter) res.set("Retry-After", error.retryAfter);
    return res.status(error.status).json({ error: error.message, code: error.code });
  }
  console.error("Falha interna no serviço de conversa multi-nuvem:", error);
  return res.status(500).json({
    error: "O serviço de conversa encontrou um erro interno. Tente novamente.",
    code: "ai_chat_internal_error",
  });
}

function sendWebSearchError(res: express.Response, error: unknown) {
  if (res.destroyed || res.headersSent) return res;
  if (error instanceof WebSearchUpstreamError) {
    if (error.retryAfter) res.set("Retry-After", error.retryAfter);
    return res.status(error.status).json({ error: error.message, code: error.code });
  }
  console.error("Falha interna na pesquisa Web:", error);
  return res.status(500).json({
    error: "A pesquisa na Web encontrou um erro interno. Tente novamente.",
    code: "web_search_internal_error",
  });
}

function createRequestAbortScope(
  req: express.Request,
  res: express.Response,
  timeoutMs: number,
) {
  const controller = new AbortController();
  const abortIfOpen = () => {
    if (!res.writableEnded) controller.abort();
  };
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  req.once("aborted", abortIfOpen);
  res.once("close", abortIfOpen);
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timer);
      req.removeListener("aborted", abortIfOpen);
      res.removeListener("close", abortIfOpen);
    },
  };
}

function hasExpectedAudioSignature(buffer: Buffer, mimeType: string): boolean {
  if (mimeType === "audio/webm") {
    return buffer.length >= 4 && buffer.subarray(0, 4).equals(Buffer.from([0x1A, 0x45, 0xDF, 0xA3]));
  }
  if (mimeType === "audio/ogg") return buffer.toString("ascii", 0, 4) === "OggS";
  if (mimeType === "audio/wav" || mimeType === "audio/x-wav") {
    return buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WAVE";
  }
  if (mimeType === "audio/mp4" || mimeType === "audio/m4a" || mimeType === "audio/x-m4a") {
    return buffer.toString("ascii", 4, 8) === "ftyp";
  }
  if (mimeType === "audio/mpeg" || mimeType === "audio/mp3") {
    return buffer.toString("ascii", 0, 3) === "ID3"
      || (buffer.length >= 2 && buffer[0] === 0xFF && (buffer[1] & 0xE0) === 0xE0);
  }
  return false;
}

async function startServer() {
  const app = express();
  const PORT = desktop ? 48763 : Number(process.env.PORT) || 3000;
  const HOST = desktop ? "127.0.0.1" : resolveServerHost(process.env.HOST);
  const isProduction = process.env.NODE_ENV === "production"
    || process.env.npm_lifecycle_event === "start";

  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Permissions-Policy": "camera=(self), microphone=(self), fullscreen=(self), geolocation=()",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
    next();
  });
  if (desktop) installDesktop(app);
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  const voiceRecordingUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, callback) => {
      const baseMimeType = file.mimetype.toLowerCase().split(";", 1)[0].trim();
      const allowedTypes = new Set([
        "audio/webm", "audio/ogg", "audio/mp4", "audio/m4a", "audio/x-m4a",
        "audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav",
      ]);
      if (allowedTypes.has(baseMimeType)) return callback(null, true);
      return callback(new Error("Envie uma gravação de áudio válida."));
    },
  }).single("audio");

  const parseVoiceRecording: express.RequestHandler = (req, res, next) => {
    voiceRecordingUpload(req, res, (error: unknown) => {
      if (!error) return next();
      if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({
          error: "A gravação pode ter no máximo 15 MB.",
          code: "voice_recording_too_large",
        });
      }
      return res.status(400).json({
        error: error instanceof Error ? error.message : "Não foi possível receber a gravação.",
        code: "voice_recording_invalid",
      });
    });
  };

  app.use(express.json({ limit: '2mb' }));
  app.use(((error: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (error instanceof SyntaxError) {
      return res.status(400).json({ error: "O corpo JSON enviado é inválido.", code: "invalid_json" });
    }
    if (isRecordLike(error) && error.type === "entity.too.large") {
      return res.status(413).json({ error: "A solicitação JSON ultrapassou 2 MB.", code: "json_too_large" });
    }
    return next(error);
  }) as express.ErrorRequestHandler);

  // Health check endpoint
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", timestamp: Date.now() });
  });

  app.get("/api/project/source-status/:requestId", (req, res) => {
    res.set("Cache-Control", "no-store, max-age=0");
    const requestId = normalizeProjectDownloadRequestId(req.params.requestId);
    if (!requestId) {
      return res.status(400).json({ error: "Identificador de download inválido." });
    }

    pruneProjectDownloadStatuses();
    const status = projectDownloadStatuses.get(requestId);
    return res.json(status || { state: "pending", updatedAt: Date.now() });
  });

  app.post("/api/project/save-local", async (req, res) => {
    res.set("Cache-Control", "no-store, max-age=0");
    if (!isLoopbackRequest(req) || req.get("X-RoboVoice-Local-Action") !== "save-project") {
      return res.status(403).json({
        error: "O salvamento local só pode ser iniciado pela interface local do RoboVoice.",
        code: "project_local_save_forbidden",
      });
    }

    try {
      await prepareLatestPortableBuild(process.cwd());
      const plan = await createProjectArchivePlan(process.cwd());
      const downloadDirectory = process.env.ROBOVOICE_DOWNLOAD_DIR?.trim()
        || path.join(os.homedir(), "Downloads");
      const saved = await saveProjectSourceZipToDirectory(process.cwd(), downloadDirectory, plan);
      return res.json({
        filename: saved.plan.downloadFilename,
        revision: saved.plan.revision,
        version: saved.plan.version,
        generatedAt: saved.plan.generatedAt,
        savedPath: saved.filePath,
        bytes: saved.bytes,
      });
    } catch (error) {
      console.error("Não foi possível salvar o ZIP na pasta Downloads:", error);
      return res.status(500).json({
        error: "Não foi possível salvar o ZIP na pasta Downloads do computador.",
        code: "project_local_save_failed",
      });
    }
  });

  app.get("/api/project/source.zip", async (req, res) => {
    const suppliedRequestId = req.query.requestId;
    const requestId = normalizeProjectDownloadRequestId(suppliedRequestId);
    if (suppliedRequestId !== undefined && !requestId) {
      return res.status(400).json({
        error: "O identificador do download é inválido.",
        code: "project_download_invalid_request_id",
      });
    }

    updateProjectDownloadStatus(requestId, { state: "preparing" });
    try {
      await prepareLatestPortableBuild(process.cwd());
      const plan = await createProjectArchivePlan(process.cwd());
      updateProjectDownloadStatus(requestId, {
        state: "streaming",
        filename: plan.downloadFilename,
        revision: plan.revision,
        version: plan.version,
        generatedAt: plan.generatedAt,
      });
      const { buffer } = await createProjectSourceZipBuffer(process.cwd(), plan);
      res.set({
        "Content-Type": "application/zip",
        "Content-Length": buffer.byteLength.toString(),
        "Content-Disposition": `attachment; filename="${plan.downloadFilename}"`,
        "Cache-Control": "no-store, max-age=0",
        Pragma: "no-cache",
        Expires: "0",
        "X-Content-Type-Options": "nosniff",
        "X-RoboVoice-Version": plan.version,
        "X-RoboVoice-Revision": plan.revision,
        "X-RoboVoice-Generated-At": plan.generatedAt,
      });
      res.once("finish", () => {
        updateProjectDownloadStatus(requestId, {
          state: "complete",
          filename: plan.downloadFilename,
          revision: plan.revision,
          version: plan.version,
          generatedAt: plan.generatedAt,
        });
      });
      res.once("close", () => {
        if (!res.writableFinished) {
          updateProjectDownloadStatus(requestId, {
            state: "error",
            error: "O navegador interrompeu o recebimento do ZIP.",
          });
        }
      });
      return res.send(buffer);
    } catch (error) {
      console.error("Não foi possível preparar o ZIP do projeto:", error);
      updateProjectDownloadStatus(requestId, {
        state: "error",
        error: "Não foi possível preparar o arquivo ZIP do projeto.",
      });
      if (!res.headersSent) {
        return res.status(500).json({
          error: "Não foi possível preparar o arquivo ZIP do projeto.",
          code: "project_archive_failed",
        });
      }
      if (!res.writableEnded) res.destroy();
    }
  });

  app.get("/api/tts/groq/status", (_req, res) => {
    res.json({ hasServerApiKey: Boolean(process.env.GROQ_API_KEY?.trim()) });
  });

  app.get("/api/capabilities", (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(readServerCapabilities(process.env));
  });

  app.get("/api/tts/status", (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(readServerCapabilities(process.env).tts);
  });

  app.get("/api/ai/status", (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(readServerCapabilities(process.env).ai);
  });

  app.post("/api/ai/respond", async (req, res) => {
    const providerId = req.body?.provider;
    if (!isAIProviderId(providerId)) {
      return res.status(400).json({ error: "Selecione um provedor de IA suportado.", code: "ai_provider_invalid" });
    }
    const provider = getAIProvider(providerId);
    const environmentKey = process.env[provider.environmentVariable];
    const key = resolveApiKey(req.body?.apiKey, environmentKey);
    if (!key) {
      return res.status(400).json({
        error: `Informe uma chave da ${provider.shortName} na tela ou configure ${provider.environmentVariable} no servidor.`,
        code: `${providerId}_missing_api_key`,
      });
    }
    const model = typeof req.body?.model === "string" ? req.body.model : provider.defaultModel;
    if (!isAIModelSupported(providerId, model)) {
      return res.status(400).json({ error: "O modelo selecionado não é suportado nesta nuvem.", code: "ai_model_invalid" });
    }
    const tools = isRecordLike(req.body?.tools) ? req.body.tools : {};
    const abortScope = createRequestAbortScope(req, res, 80_000);
    try {
      const result = await generateAIChatReply({
        provider: providerId,
        apiKey: key,
        model,
        messages: req.body?.messages,
        systemPrompt: req.body?.systemPrompt,
        knowledge: req.body?.knowledge,
        enableWebSearch: tools.webSearch === true,
        enableCamera: tools.camera === true,
        toolHistory: req.body?.toolHistory,
        signal: abortScope.signal,
      });
      return res.json(result);
    } catch (error) {
      return sendAIChatError(res, error);
    } finally {
      abortScope.dispose();
    }
  });

  app.post("/api/tools/web-search", async (req, res) => {
    const key = resolveApiKey(req.body?.apiKey, process.env.BRAVE_SEARCH_API_KEY);
    if (!key) {
      return res.status(400).json({
        error: "Configure uma chave do Brave Search para permitir pesquisas na Web.",
        code: "brave_missing_api_key",
      });
    }
    const query = typeof req.body?.query === "string" ? req.body.query : "";
    if (!query.trim()) {
      return res.status(400).json({ error: "Digite o que deve ser pesquisado.", code: "brave_query_missing" });
    }
    const abortScope = createRequestAbortScope(req, res, 25_000);
    try {
      const results = await searchBraveWeb({ apiKey: key, query, signal: abortScope.signal });
      return res.json({ results });
    } catch (error) {
      return sendWebSearchError(res, error);
    } finally {
      abortScope.dispose();
    }
  });

  app.post("/api/voice-chat/groq/transcribe", parseVoiceRecording, async (req, res) => {
    const key = resolveApiKey(req.body?.apiKey, process.env.GROQ_API_KEY);
    if (!key) {
      return res.status(400).json({
        error: "Informe uma chave da API do Groq para usar a conversa por voz.",
        code: "groq_missing_api_key",
      });
    }
    if (!req.file?.buffer?.length) {
      return res.status(400).json({
        error: "Nenhuma gravação de áudio foi recebida.",
        code: "voice_recording_missing",
      });
    }
    const transcriptionModel = typeof req.body?.model === "string"
      ? req.body.model
      : GROQ_TRANSCRIPTION_MODEL;
    if (!isGroqTranscriptionModelSupported(transcriptionModel)) {
      return res.status(400).json({
        error: "O modelo de transcrição selecionado não é suportado.",
        code: "groq_transcription_model_invalid",
      });
    }
    const recordingMimeType = req.file.mimetype.toLowerCase().split(";", 1)[0].trim();
    if (!hasExpectedAudioSignature(req.file.buffer, recordingMimeType)) {
      return res.status(400).json({
        error: "O conteúdo da gravação não corresponde a um formato de áudio aceito.",
        code: "voice_recording_signature_invalid",
      });
    }

    const abortScope = createRequestAbortScope(req, res, 70_000);
    try {
      const text = await transcribeGroqRecording({
        apiKey: key,
        audio: req.file.buffer,
        mimeType: recordingMimeType,
        signal: abortScope.signal,
        model: transcriptionModel,
      });
      return res.json({ text });
    } catch (error) {
      return sendGroqError(res, error);
    } finally {
      abortScope.dispose();
    }
  });

  app.post("/api/voice-chat/groq/respond", async (req, res) => {
    const key = resolveApiKey(req.body?.apiKey, process.env.GROQ_API_KEY);
    if (!key) {
      return res.status(400).json({
        error: "Informe uma chave da API do Groq para usar a conversa por voz.",
        code: "groq_missing_api_key",
      });
    }

    const model = typeof req.body?.model === "string" ? req.body.model : "";
    if (!isGroqChatModelSupported(model)) {
      return res.status(400).json({
        error: "O modelo de conversa selecionado não é suportado.",
        code: "groq_chat_model_invalid",
      });
    }
    const messages = normalizeGroqChatMessages(req.body?.messages);
    if (messages.length === 0 || messages[messages.length - 1]?.role !== "user") {
      return res.status(400).json({
        error: "Envie ao menos uma mensagem do usuário para iniciar a conversa.",
        code: "groq_chat_message_missing",
      });
    }

    const abortScope = createRequestAbortScope(req, res, 70_000);
    try {
      const result = await generateGroqVoiceReply({ apiKey: key, model, messages, signal: abortScope.signal });
      return res.json(result);
    } catch (error) {
      return sendGroqError(res, error);
    } finally {
      abortScope.dispose();
    }
  });

  app.post("/api/tts/groq/validate", async (req, res) => {
    const key = resolveApiKey(req.body?.apiKey, process.env.GROQ_API_KEY);
    if (!key) {
      return res.status(400).json({
        error: "Informe uma chave da API do Groq na tela ou configure GROQ_API_KEY no servidor.",
        code: "groq_missing_api_key",
      });
    }

    const abortScope = createRequestAbortScope(req, res, 55_000);
    try {
      const modelIds = await validateGroqAccess(key, abortScope.signal);
      const supportedIds = new Set(GROQ_MODELS.map((model) => model.id));
      const availableModels = modelIds.filter((modelId) => supportedIds.has(modelId));
      if (availableModels.length === 0) {
        return res.status(403).json({
          error: "A chave é válida, mas nenhum modelo Orpheus está disponível para esta conta.",
          code: "groq_tts_unavailable",
        });
      }
      return res.json({ ok: true, availableModels });
    } catch (error) {
      return sendGroqError(res, error);
    } finally {
      abortScope.dispose();
    }
  });

  // Groq Text-to-Speech Proxy
  app.post("/api/tts/groq", async (req, res) => {
    const abortScope = createRequestAbortScope(req, res, 120_000);
    try {
      const { apiKey, model = GROQ_ENGLISH_MODEL, voice = "autumn", input, speed = 1.0 } = req.body || {};
      const key = resolveApiKey(apiKey, process.env.GROQ_API_KEY);

      if (!key) {
        return res.status(400).json({
          error: "Informe uma chave da API do Groq na tela ou configure GROQ_API_KEY no servidor.",
          code: "groq_missing_api_key",
        });
      }

      if (typeof input !== "string" || !input.trim()) {
        return res.status(400).json({ error: "O texto para sintetizar está vazio.", code: "groq_empty_input" });
      }
      if (typeof model !== "string" || !isGroqModelSupported(model)) {
        return res.status(400).json({ error: "O modelo Orpheus selecionado não é suportado.", code: "groq_invalid_model" });
      }
      if (typeof voice !== "string" || !isGroqVoiceCompatible(model, voice)) {
        return res.status(400).json({
          error: "A voz selecionada não pertence ao idioma do modelo Orpheus escolhido.",
          code: "groq_invalid_voice",
        });
      }

      const numericSpeed = Number(speed);
      if (!Number.isFinite(numericSpeed) || numericSpeed < 0.5 || numericSpeed > 5) {
        return res.status(400).json({
          error: "A velocidade da voz do Groq deve estar entre 0,5 e 5.",
          code: "groq_invalid_speed",
        });
      }

      const cleanInput = input.trim();
      if (countCharacters(cleanInput) > GROQ_MAX_TOTAL_CHARS) {
        return res.status(400).json({
          error: `O texto pode ter no máximo ${GROQ_MAX_TOTAL_CHARS} caracteres no Groq.`,
          code: "groq_input_too_long",
        });
      }

      const chunks = splitGroqSpeechText(cleanInput, model === GROQ_ENGLISH_MODEL);
      const wavChunks: Buffer[] = [];
      for (const chunk of chunks) {
        wavChunks.push(await fetchGroqSpeechChunk({
          apiKey: key,
          model,
          voice,
          input: chunk,
          speed: numericSpeed,
          signal: abortScope.signal,
        }));
      }

      const audioBuffer = mergeWavBuffers(wavChunks, wavChunks.length > 1 ? getNodeAudioCore() : null);
      res.set({
        "Content-Type": "audio/wav",
        "Content-Length": audioBuffer.length.toString(),
        "Cache-Control": "no-cache",
        "X-Groq-Chunk-Count": chunks.length.toString(),
      });

      return res.send(audioBuffer);
    } catch (error) {
      return sendGroqError(res, error);
    } finally {
      abortScope.dispose();
    }
  });

  // OpenAI TTS Proxy (Excelente para PT-BR)
  app.post("/api/tts/openai", async (req, res) => {
    const abortScope = createRequestAbortScope(req, res, 65_000);
    try {
      const { apiKey, model = "tts-1", voice = "alloy", input, speed = 1.0 } = req.body || {};
      const key = resolveApiKey(apiKey, process.env.OPENAI_API_KEY);

      if (!key) {
        return res.status(400).json({ error: "OpenAI API Key não foi fornecida." });
      }

      if (typeof input !== "string" || !input.trim()) {
        return res.status(400).json({ error: "Texto de entrada (input) está vazio." });
      }
      if (input.trim().length > MAX_EXTERNAL_TTS_INPUT_CHARS) {
        return res.status(400).json({ error: `O texto pode ter no máximo ${MAX_EXTERNAL_TTS_INPUT_CHARS} caracteres.` });
      }
      if (typeof model !== "string" || !OPENAI_TTS_MODELS.has(model)) {
        return res.status(400).json({ error: "O modelo de voz da OpenAI selecionado não é suportado." });
      }
      if (typeof voice !== "string" || !OPENAI_TTS_VOICES.has(voice)) {
        return res.status(400).json({ error: "A voz da OpenAI selecionada não é suportada." });
      }
      const numericSpeed = Number(speed);
      if (!Number.isFinite(numericSpeed) || numericSpeed < 0.25 || numericSpeed > 4) {
        return res.status(400).json({ error: "A velocidade da voz da OpenAI deve estar entre 0,25 e 4." });
      }

      const response = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        signal: abortScope.signal,
        headers: {
          "Authorization": `Bearer ${key.trim()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          voice,
          input: input.trim(),
          response_format: "mp3",
          speed: numericSpeed,
        }),
      });

      if (!response.ok) {
        return await sendExternalTtsUpstreamError(res, "OpenAI", response);
      }

      const audioBuffer = await readLimitedAudioResponse(response);
      if (!audioBuffer || !isExpectedExternalAudioResponse(response, audioBuffer.byteLength)) {
        return res.status(502).json({
          error: "A OpenAI devolveu uma resposta de áudio inválida ou grande demais.",
          code: "openai_invalid_audio",
        });
      }
      res.set({
        "Content-Type": "audio/mpeg",
        "Content-Length": audioBuffer.byteLength.toString(),
        "Cache-Control": "no-store",
      });

      return res.send(audioBuffer);
    } catch (error: unknown) {
      console.error("Falha no proxy de voz da OpenAI:", error instanceof Error ? error.message : "erro desconhecido");
      if (res.destroyed || res.headersSent) return res;
      return res.status(abortScope.signal.aborted ? 504 : 502).json({
        error: abortScope.signal.aborted
          ? "A geração de voz demorou demais e foi cancelada."
          : "Não foi possível concluir a síntese com a OpenAI.",
      });
    } finally {
      abortScope.dispose();
    }
  });

  // ElevenLabs TTS Proxy (Ultra realista para PT-BR)
  app.post("/api/tts/elevenlabs/voices", async (req, res) => {
    const abortScope = createRequestAbortScope(req, res, 25_000);
    try {
      const key = resolveApiKey(req.body?.apiKey, process.env.ELEVENLABS_API_KEY);
      if (!key) {
        return res.status(400).json({
          error: "A chave da ElevenLabs não foi fornecida.",
          code: "elevenlabs_missing_api_key",
        });
      }
      const response = await fetch("https://api.elevenlabs.io/v2/voices?page_size=100&include_total_count=false", {
        signal: abortScope.signal,
        headers: { "xi-api-key": key },
      });
      if (!response.ok) return await sendExternalTtsUpstreamError(res, "ElevenLabs", response);

      const payload: unknown = await response.json();
      if (!isRecordLike(payload) || !Array.isArray(payload.voices)) {
        return res.status(502).json({
          error: "A ElevenLabs devolveu um catálogo de vozes inválido.",
          code: "elevenlabs_invalid_voice_catalog",
        });
      }
      const voices = payload.voices.slice(0, 100).flatMap((voice): Array<Record<string, string>> => {
        if (!isRecordLike(voice)
          || typeof voice.voice_id !== "string"
          || !/^[A-Za-z0-9_-]{5,100}$/u.test(voice.voice_id)
          || typeof voice.name !== "string"
          || !voice.name.trim()) return [];
        const labels = isRecordLike(voice.labels) ? voice.labels : {};
        return [{
          id: voice.voice_id,
          name: voice.name.trim().slice(0, 100),
          category: typeof voice.category === "string" ? voice.category.slice(0, 40) : "voice",
          gender: typeof labels.gender === "string" ? labels.gender.slice(0, 30) : "",
          accent: typeof labels.accent === "string" ? labels.accent.slice(0, 60) : "",
        }];
      });
      res.set("Cache-Control", "no-store");
      return res.json({ voices });
    } catch (error: unknown) {
      console.error("Falha ao consultar vozes da ElevenLabs:", error instanceof Error ? error.message : "erro desconhecido");
      if (res.destroyed || res.headersSent) return res;
      return res.status(abortScope.signal.aborted ? 504 : 502).json({
        error: abortScope.signal.aborted
          ? "A consulta de vozes demorou demais e foi cancelada."
          : "Não foi possível consultar as vozes disponíveis na ElevenLabs.",
      });
    } finally {
      abortScope.dispose();
    }
  });

  app.post("/api/tts/elevenlabs", async (req, res) => {
    const abortScope = createRequestAbortScope(req, res, 65_000);
    try {
      const { apiKey, voiceId = "21m00Tcm4TlvDq8ikWAM", text, modelId = "eleven_multilingual_v2" } = req.body || {};
      const key = resolveApiKey(apiKey, process.env.ELEVENLABS_API_KEY);

      if (!key) {
        return res.status(400).json({ error: "ElevenLabs API Key não foi fornecida." });
      }

      if (typeof text !== "string" || !text.trim()) {
        return res.status(400).json({ error: "Texto de entrada está vazio." });
      }
      if (text.trim().length > MAX_EXTERNAL_TTS_INPUT_CHARS) {
        return res.status(400).json({ error: `O texto pode ter no máximo ${MAX_EXTERNAL_TTS_INPUT_CHARS} caracteres.` });
      }
      if (typeof voiceId !== "string" || !/^[A-Za-z0-9_-]{5,100}$/.test(voiceId)) {
        return res.status(400).json({ error: "O identificador da voz ElevenLabs é inválido." });
      }
      if (typeof modelId !== "string" || !isElevenLabsModelSupported(modelId)) {
        return res.status(400).json({ error: "O modelo de voz ElevenLabs é inválido." });
      }

      const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
        method: "POST",
        signal: abortScope.signal,
        headers: {
          "xi-api-key": key.trim(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text: text.trim(),
          model_id: modelId,
          voice_settings: {
            stability: 0.5,
            similarity_boost: 0.75,
          },
        }),
      });

      if (!response.ok) {
        return await sendExternalTtsUpstreamError(res, "ElevenLabs", response);
      }

      const audioBuffer = await readLimitedAudioResponse(response);
      if (!audioBuffer || !isExpectedExternalAudioResponse(response, audioBuffer.byteLength)) {
        return res.status(502).json({
          error: "A ElevenLabs devolveu uma resposta de áudio inválida ou grande demais.",
          code: "elevenlabs_invalid_audio",
        });
      }
      res.set({
        "Content-Type": "audio/mpeg",
        "Content-Length": audioBuffer.byteLength.toString(),
        "Cache-Control": "no-store",
      });

      return res.send(audioBuffer);
    } catch (error: unknown) {
      console.error("Falha no proxy de voz da ElevenLabs:", error instanceof Error ? error.message : "erro desconhecido");
      if (res.destroyed || res.headersSent) return res;
      return res.status(abortScope.signal.aborted ? 504 : 502).json({
        error: abortScope.signal.aborted
          ? "A geração de voz demorou demais e foi cancelada."
          : "Não foi possível concluir a síntese com a ElevenLabs.",
      });
    } finally {
      abortScope.dispose();
    }
  });

  // Azure Speech: vozes neurais nativas em português brasileiro, com cota F0 mensal.
  app.post("/api/tts/azure", async (req, res) => {
    const abortScope = createRequestAbortScope(req, res, 65_000);
    try {
      const {
        apiKey,
        region = process.env.AZURE_SPEECH_REGION || AZURE_DEFAULT_REGION,
        voice = AZURE_DEFAULT_VOICE,
        input,
        speed = 1,
      } = req.body || {};
      const key = resolveApiKey(apiKey, process.env.AZURE_SPEECH_KEY);
      const normalizedRegion = normalizeAzureRegion(region);
      const numericSpeed = Number(speed);

      if (!key) {
        return res.status(400).json({
          error: "A chave do Azure Speech não foi fornecida.",
          code: "azure_missing_api_key",
        });
      }
      if (typeof input !== "string" || !input.trim()) {
        return res.status(400).json({ error: "Texto de entrada está vazio." });
      }
      if (input.trim().length > MAX_EXTERNAL_TTS_INPUT_CHARS) {
        return res.status(400).json({ error: `O texto pode ter no máximo ${MAX_EXTERNAL_TTS_INPUT_CHARS} caracteres.` });
      }
      if (!isAzureRegionValid(normalizedRegion)) {
        return res.status(400).json({ error: "A região do Azure Speech é inválida." });
      }
      if (typeof voice !== "string" || !isAzureVoiceSupported(voice)) {
        return res.status(400).json({ error: "A voz brasileira selecionada não é compatível com o Azure Speech." });
      }
      if (!Number.isFinite(numericSpeed) || numericSpeed < 0.5 || numericSpeed > 2) {
        return res.status(400).json({ error: "A velocidade do Azure Speech deve estar entre 0,5 e 2." });
      }

      const response = await fetch(
        `https://${normalizedRegion}.tts.speech.microsoft.com/cognitiveservices/v1`,
        {
          method: "POST",
          signal: abortScope.signal,
          headers: {
            "Ocp-Apim-Subscription-Key": key,
            "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
            "User-Agent": "RoboVoice-Studio",
          },
          body: buildAzureSsml(input, voice, numericSpeed),
        },
      );

      if (!response.ok) {
        return await sendExternalTtsUpstreamError(res, "Azure", response);
      }

      const audioBuffer = await readLimitedAudioResponse(response);
      if (!audioBuffer || !isExpectedExternalAudioResponse(response, audioBuffer.byteLength)) {
        return res.status(502).json({
          error: "O Azure Speech devolveu uma resposta de áudio inválida ou grande demais.",
          code: "azure_invalid_audio",
        });
      }
      res.set({
        "Content-Type": "audio/mpeg",
        "Content-Length": audioBuffer.byteLength.toString(),
        "Cache-Control": "no-store",
      });
      return res.send(audioBuffer);
    } catch (error: unknown) {
      console.error("Falha no proxy de voz do Azure:", error instanceof Error ? error.message : "erro desconhecido");
      if (res.destroyed || res.headersSent) return res;
      return res.status(abortScope.signal.aborted ? 504 : 502).json({
        error: abortScope.signal.aborted
          ? "A geração de voz demorou demais e foi cancelada."
          : "Não foi possível concluir a síntese com o Azure Speech.",
      });
    } finally {
      abortScope.dispose();
    }
  });

  // A missing API endpoint must not return the single-page app with HTTP 200.
  const apiNotFound: express.RequestHandler = (_req, res) => {
    res.status(404).json({ error: "Rota não encontrada.", code: "not_found" });
  };
  app.get("/robovoice-android.apk", (_req, res) => {
    res.type("application/vnd.android.package-archive");
    res.sendFile(path.join(process.cwd(), "public", "robovoice-android.apk"));
  });

  // Vite middleware for development vs static build in production
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        // A geração do ZIP recompila o portátil dentro de dist/. Esses
        // artefatos não podem recarregar a página no meio do download.
        watch: { ignored: ["**/dist/**"] },
      },
      appType: "spa",
    });
    app.get("/api/app-version", (_req, res) => {
      const constants = vite.config.define;
      res.json({
        version: JSON.parse(constants?.__ROBOVOICE_VERSION__),
        build: JSON.parse(constants?.__ROBOVOICE_BUILD_TIME__),
      });
    });
    app.use("/api", apiNotFound);
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist", "client");
    app.get("/api/app-version", (_req, res) => res.sendFile(path.join(distPath, "app-version.json")));
    app.use("/api", apiNotFound);
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  if (desktop) return reportDesktopStart(app.listen(PORT, HOST));
  app.listen(PORT, HOST, () => {
    console.log(`Server running on ${formatServerAddress(HOST, PORT)}`);
  });
}

startServer();
