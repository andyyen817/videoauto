import { useState, useCallback, useRef } from 'react';
import { autoPublishService } from '../services/autoPublishService';
import type { WorkflowConfig, WorkflowProgressEvent } from '../services/autoPublishService';
import type { AutoPublishState, LogEntry, WorkflowResult } from '../types/autoPublish';

export function useAutoPublish() {
  const [state, setState] = useState<AutoPublishState>({
    isRunning: false,
    loginStatus: { xhs: false, creator: false },
    currentStep: null,
    progress: 0,
    logs: [],
    qrCodes: { xhs: null, creator: null },
    result: null,
  });

  const abortControllerRef = useRef<AbortController | null>(null);

  const addLog = useCallback((type: LogEntry['type'], message: string) => {
    const timestamp = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    setState((prev) => ({
      ...prev,
      logs: [...prev.logs, { type, message, timestamp }],
    }));
  }, []);

  const clearLogs = useCallback(() => {
    setState((prev) => ({
      ...prev,
      logs: [],
      result: null,
    }));
  }, []);

  const executeWorkflow = useCallback(async (config: WorkflowConfig) => {
    if (state.isRunning) return;

    setState((prev) => ({
      ...prev,
      isRunning: true,
      progress: 0,
      currentStep: null,
      result: null,
    }));

    clearLogs();
    addLog('info', '========================================');
    addLog('info', '🚀 开始自动发布工作流');
    addLog('info', '========================================');

    abortControllerRef.current = new AbortController();

    try {
      await autoPublishService.executeWorkflow(
        config,
        (event: WorkflowProgressEvent) => {
          if (event.success !== undefined) {
            if (event.success) {
              addLog('success', '========================================');
              addLog('success', '🎉 工作流完成！');
              addLog('success', '========================================');
              if (event.videoPath) addLog('info', `视频路径: ${event.videoPath}`);
              if (event.draftId) addLog('info', `草稿ID: ${event.draftId}`);

              setState((prev) => ({
                ...prev,
                result: {
                  success: true,
                  videoPath: event.videoPath,
                  draftId: event.draftId,
                  script: event.script,
                },
              }));
            } else {
              addLog('error', `❌ 工作流失败: ${event.error || '未知错误'}`);
              setState((prev) => ({
                ...prev,
                result: {
                  success: false,
                  error: event.error,
                },
              }));
            }
          } else if (event.step && event.message) {
            addLog('info', `[步骤 ${event.step}] ${event.message} (${event.progress}%)`);
            setState((prev) => ({
              ...prev,
              currentStep: event.message,
              progress: event.progress || 0,
            }));
          }
        },
        abortControllerRef.current.signal
      );
    } catch (error) {
      console.error('Workflow execution failed:', error);
      const errorMessage = error instanceof Error ? error.message : '未知错误';

      // 检测是否需要登录
      if (errorMessage.includes('NEED_LOGIN')) {
        addLog('warning', '⚠️ 检测到需要登录小红书');
        addLog('info', '💡 请扫描二维码登录后重试');

        // 触发登录状态检查，这会自动显示二维码
        // 注意：这里需要父组件重新调用checkLoginStatus
        setState((prev) => ({
          ...prev,
          result: {
            success: false,
            error: '需要登录小红书，请扫描二维码后重试',
            needLogin: true,
          },
        }));
      } else {
        addLog('error', `❌ 失败: ${errorMessage}`);
        setState((prev) => ({
          ...prev,
          result: {
            success: false,
            error: errorMessage,
          },
        }));
      }
    } finally {
      setState((prev) => ({
        ...prev,
        isRunning: false,
      }));
      abortControllerRef.current = null;
    }
  }, [state.isRunning, addLog, clearLogs]);

  const stopWorkflow = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      addLog('warning', '⚠️ 用户停止工作流');
    }
    setState((prev) => ({
      ...prev,
      isRunning: false,
    }));
  }, [addLog]);

  return {
    state,
    executeWorkflow,
    stopWorkflow,
    addLog,
    clearLogs,
  };
}
