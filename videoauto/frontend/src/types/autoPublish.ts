export interface LoginStatus {
  xhs: boolean;
  creator: boolean;
}

export interface AutoPublishState {
  isRunning: boolean;
  loginStatus: LoginStatus;
  currentStep: string | null;
  progress: number;
  logs: LogEntry[];
  qrCodes: {
    xhs: string | null;
    creator: string | null;
  };
  result: WorkflowResult | null;
}

export interface LogEntry {
  type: 'info' | 'success' | 'warning' | 'error';
  message: string;
  timestamp: string;
}

export interface WorkflowResult {
  success: boolean;
  videoPath?: string;
  draftId?: string;
  script?: string;
  error?: string;
  needLogin?: boolean;
}

export interface WorkflowProgress {
  step: number;
  message: string;
  progress: number;
}
