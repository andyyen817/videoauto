const API_BASE = 'http://localhost:8200';

export interface QRCodeResponse {
  success: boolean;
  qrCodeUrl?: string;
  message?: string;
  error?: string;
}

export interface LoginCheckResponse {
  success: boolean;
  isLoggedIn: boolean;
  message?: string;
}

export interface WorkflowConfig {
  projectPath: string;
  productInfo?: string;
  theme?: string;
  targetDuration?: number;
  platform?: string;
  matchThreshold?: number;
  autoPublish?: boolean;
  ttsService?: string;
  paddleVoice?: string;
  voiceSpeed?: number;
}

export interface WorkflowProgressEvent {
  step?: number;
  message?: string;
  progress?: number;
  success?: boolean;
  videoPath?: string;
  draftId?: string;
  script?: string;
  error?: string;
}

export const autoPublishService = {
  /**
   * Check XHS main site login status
   */
  async checkXHSLogin(): Promise<LoginCheckResponse> {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);

      const response = await fetch(`${API_BASE}/api/xhs/check-login-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'explore' }),
        signal: controller.signal,
      });

      clearTimeout(timeout);
      return await response.json();
    } catch (error) {
      console.error('[XHS] Login check failed:', error);
      return {
        success: false,
        isLoggedIn: false,
        message: error instanceof Error ? error.message : 'Check failed',
      };
    }
  },

  /**
   * Check Creator Center login status
   */
  async checkCreatorLogin(): Promise<LoginCheckResponse> {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);

      const response = await fetch(`${API_BASE}/api/xhs-toolkit/check-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
        signal: controller.signal,
      });

      clearTimeout(timeout);
      return await response.json();
    } catch (error) {
      console.error('[Creator] Login check failed:', error);
      return {
        success: false,
        isLoggedIn: false,
        message: error instanceof Error ? error.message : 'Check failed',
      };
    }
  },

  /**
   * Get XHS main site QR code
   */
  async getXHSQRCode(): Promise<QRCodeResponse> {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);

      const response = await fetch(`${API_BASE}/api/xhs/get-qr-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'explore' }),
        signal: controller.signal,
      });

      clearTimeout(timeout);
      return await response.json();
    } catch (error) {
      console.error('[XHS] Get QR code failed:', error);
      return {
        success: false,
        message: error instanceof Error ? error.message : 'Failed to get QR code',
      };
    }
  },

  /**
   * Get Creator Center QR code
   */
  async getCreatorQRCode(): Promise<QRCodeResponse> {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000); // Bug #4 fix: 30s timeout

      const response = await fetch(`${API_BASE}/api/xhs-toolkit/get-qr-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
        signal: controller.signal, // Bug #4 fix: Add abort signal
      });

      clearTimeout(timeout);
      return await response.json();
    } catch (error) {
      console.error('[Creator] Get QR code failed:', error);
      return {
        success: false,
        message: error instanceof Error ? error.message : 'Failed to get QR code',
      };
    }
  },

  /**
   * Execute full auto-publish workflow with SSE streaming
   */
  async executeWorkflow(
    config: WorkflowConfig,
    onProgress: (event: WorkflowProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<void> {
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;

    try {
      const response = await fetch(`${API_BASE}/api/auto-workflow/full-process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
        signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      reader = response.body?.getReader() || null;
      if (!reader) {
        throw new Error('No response body');
      }

      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          break;
        }

        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const dataStr = line.substring(6);
            if (!dataStr) continue; // Bug #7 fix: Skip empty data strings
            try {
              const data = JSON.parse(dataStr) as WorkflowProgressEvent;
              onProgress(data);
            } catch (parseError) {
              console.error('Failed to parse SSE data:', parseError, dataStr);
            }
          }
        }
      }
    } catch (error) {
      console.error('Workflow execution failed:', error);
      // Bug #2 fix: Cleanup reader in catch block
      if (reader) {
        try {
          await reader.cancel();
        } catch (cancelError) {
          console.error('Failed to cancel reader:', cancelError);
        }
      }
      throw error;
    }
  },
};
