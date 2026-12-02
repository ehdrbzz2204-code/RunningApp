export interface SavedSession {
  accessToken: string;
  expiresAt: string | null;
  userId: string;
  email: string;
  name?: string | null;
}

export interface AuthUser {
  id: string;
  email: string;
}

export type AuthResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string; code?: number; errorKey?: string };

const DEFAULT_BASE_URL = "http://10.0.2.2:3000";

interface RawHttpResponse {
  statusCode: number;
  rawBody: string;
  networkError?: string;
}

function parseErrorCode(rawBody: string): string | undefined {
  if (!rawBody.trim()) return undefined;
  try {
    const parsed = JSON.parse(rawBody) as { error?: unknown };
    return typeof parsed.error === "string" && parsed.error.trim().length > 0
      ? parsed.error
      : undefined;
  } catch {
    return undefined;
  }
}

async function requestJson(
  baseUrl: string,
  path: string,
  method: "GET" | "POST",
  body?: Record<string, unknown>,
  token?: string,
): Promise<RawHttpResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json; charset=utf-8";
    }
    if (token && token.trim().length > 0) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${baseUrl.replace(/\/+$/, "")}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    const rawBody = await response.text();
    return { statusCode: response.status, rawBody };
  } catch {
    return {
      statusCode: -1,
      rawBody: "",
      networkError: "서버에 연결할 수 없어요. 네트워크나 서버 상태를 확인해 주세요.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export class AuthApiClient {
  constructor(private readonly baseUrl: string = DEFAULT_BASE_URL) {}

  async register(email: string, password: string): Promise<AuthResult<AuthUser>> {
    const response = await requestJson(this.baseUrl, "/auth/register", "POST", {
      email,
      password,
    });

    if (response.statusCode === 201) {
      try {
        const json = JSON.parse(response.rawBody) as {
          user?: { id?: unknown; email?: unknown };
        };
        if (typeof json.user?.id === "string" && typeof json.user?.email === "string") {
          return {
            ok: true,
            data: { id: json.user.id, email: json.user.email },
          };
        }
      } catch {
        // fallthrough
      }
      return {
        ok: false,
        message: "회원가입 응답 형식이 올바르지 않아요.",
        code: response.statusCode,
        errorKey: parseErrorCode(response.rawBody),
      };
    }

    const errorKey = parseErrorCode(response.rawBody);
    const message =
      response.statusCode === 400
        ? "이메일 형식이나 비밀번호(15~128자)를 확인해 주세요."
        : response.statusCode === 409
          ? "이미 가입된 이메일이에요."
          : response.statusCode === 429
            ? "요청이 너무 많아요. 잠시 후 다시 시도해 주세요."
            : response.networkError ?? `회원가입에 실패했어요. (${response.statusCode})`;

    return { ok: false, message, code: response.statusCode, errorKey };
  }

  async login(email: string, password: string): Promise<AuthResult<SavedSession>> {
    const response = await requestJson(this.baseUrl, "/auth/login", "POST", {
      email,
      password,
    });

    if (response.statusCode === 200) {
      try {
        const json = JSON.parse(response.rawBody) as {
          accessToken?: unknown;
          expiresAt?: unknown;
          user?: { id?: unknown; email?: unknown };
        };
        const token = typeof json.accessToken === "string" ? json.accessToken : "";
        if (
          token.trim().length > 0 &&
          typeof json.user?.id === "string" &&
          typeof json.user?.email === "string"
        ) {
          return {
            ok: true,
            data: {
              accessToken: token,
              expiresAt:
                typeof json.expiresAt === "string" && json.expiresAt.trim().length > 0
                  ? json.expiresAt
                  : null,
              userId: json.user.id,
              email: json.user.email,
            },
          };
        }
      } catch {
        // fallthrough
      }
      return {
        ok: false,
        message: "로그인 응답 형식이 올바르지 않아요.",
        code: response.statusCode,
        errorKey: parseErrorCode(response.rawBody),
      };
    }

    const errorKey = parseErrorCode(response.rawBody);
    const message =
      response.statusCode === 400
        ? "이메일과 비밀번호 형식을 확인해 주세요."
        : response.statusCode === 401
          ? "이메일 또는 비밀번호가 일치하지 않아요."
          : response.statusCode === 429
            ? "로그인 시도가 너무 많아요. 잠시 후 다시 시도해 주세요."
            : response.networkError ?? `로그인에 실패했어요. (${response.statusCode})`;

    return { ok: false, message, code: response.statusCode, errorKey };
  }

  async me(accessToken: string): Promise<AuthResult<AuthUser>> {
    const response = await requestJson(
      this.baseUrl,
      "/auth/me",
      "GET",
      undefined,
      accessToken,
    );

    if (response.statusCode === 200) {
      try {
        const json = JSON.parse(response.rawBody) as {
          user?: { id?: unknown; email?: unknown };
        };
        if (typeof json.user?.id === "string" && typeof json.user?.email === "string") {
          return {
            ok: true,
            data: { id: json.user.id, email: json.user.email },
          };
        }
      } catch {
        // fallthrough
      }
      return {
        ok: false,
        message: "계정 정보를 읽을 수 없어요.",
        code: response.statusCode,
        errorKey: parseErrorCode(response.rawBody),
      };
    }

    return {
      ok: false,
      message:
        response.statusCode === 401
          ? "세션이 만료되었어요. 다시 로그인해 주세요."
          : response.networkError ?? "계정 확인에 실패했어요.",
      code: response.statusCode,
      errorKey: parseErrorCode(response.rawBody),
    };
  }

  async logout(accessToken: string): Promise<AuthResult<void>> {
    const response = await requestJson(
      this.baseUrl,
      "/auth/logout",
      "POST",
      undefined,
      accessToken,
    );

    if ((response.statusCode >= 200 && response.statusCode < 300) || response.statusCode === 401) {
      return { ok: true, data: undefined };
    }

    return {
      ok: false,
      message: response.networkError ?? "로그아웃 요청에 실패했어요.",
      code: response.statusCode,
      errorKey: parseErrorCode(response.rawBody),
    };
  }
}
