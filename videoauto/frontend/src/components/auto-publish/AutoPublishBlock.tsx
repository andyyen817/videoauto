import React, { useEffect } from 'react';
import { Loader2, CheckCircle2, XCircle, Play, ExternalLink } from 'lucide-react';
import type { Project } from '../../types/project';
import { useLoginStatus } from '../../hooks/useLoginStatus';
import { useAutoPublish } from '../../hooks/useAutoPublish';

interface AutoPublishBlockProps {
  project: Project;
}

export const AutoPublishBlock: React.FC<AutoPublishBlockProps> = ({ project }) => {
  const {
    loginStatus,
    qrCodes,
    qrCountdowns,
    checking,
    checkLoginStatus,
    refreshQRCode,
  } = useLoginStatus();

  const { state, executeWorkflow, stopWorkflow } = useAutoPublish();

  useEffect(() => {
    checkLoginStatus();
  }, [checkLoginStatus]);

  // 当检测到需要登录时，自动刷新登录状态和二维码
  useEffect(() => {
    if (state.result && 'needLogin' in state.result && state.result.needLogin) {
      checkLoginStatus();
    }
  }, [state.result, checkLoginStatus]);

  const handleStartWorkflow = () => {
    const config = {
      projectPath: project.path,
      productInfo: project.settings?.productInfo || project.name,
      theme: project.settings?.topic || project.settings?.theme || '产品推广',
      targetDuration: project.settings?.targetDuration || 30,
      platform: 'xiaohongshu',
      matchThreshold: 0.5,
      autoPublish: true,
      ttsService: 'paddlespeech',
      paddleVoice: 'female',
      voiceSpeed: 1.0,
    };

    executeWorkflow(config);
  };

  const bothLoggedIn = loginStatus.xhs && loginStatus.creator;
  const canStart = bothLoggedIn && !state.isRunning;

  const getStatusBadge = (isLoggedIn: boolean, label: string) => {
    if (checking) {
      return (
        <div className="inline-flex items-center px-3 py-1.5 rounded-full text-sm bg-gradient-to-r from-yellow-400 to-orange-400 text-white border-0 shadow-glow">
          <div className="w-2 h-2 rounded-full bg-white mr-2 animate-pulse" />
          检查中...
        </div>
      );
    }

    return (
      <div
        className={`inline-flex items-center px-3 py-1.5 rounded-full text-sm font-medium ${
          isLoggedIn
            ? 'bg-gradient-to-r from-green-400 to-emerald-500 text-white border-0 shadow-glow'
            : 'bg-red-50 text-red-700 border border-red-200'
        }`}
      >
        <div
          className={`w-2 h-2 rounded-full mr-2 ${
            isLoggedIn ? 'bg-white' : 'bg-red-500'
          }`}
        />
        {label}: {isLoggedIn ? '已登录' : '未登录'}
      </div>
    );
  };

  const getLogColor = (type: string) => {
    switch (type) {
      case 'success':
        return 'text-green-600';
      case 'error':
        return 'text-red-600';
      case 'warning':
        return 'text-yellow-600';
      default:
        return 'text-notion-text-secondary';
    }
  };

  return (
    <div className="space-y-6">
      {/* Configuration State */}
      {!state.isRunning && !state.result && (
        <div className="bg-notion-surface p-6 rounded-xl border border-notion-border-light">
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-3 text-base leading-relaxed text-notion-text-primary">
              将内容发布到{' '}
              <span className="px-2 py-0.5 bg-gradient-to-r from-red-500 to-pink-500 text-white rounded border-0 font-medium shadow-sm">
                小红书
              </span>
              ，采用{' '}
              <span className="px-2 py-0.5 bg-gradient-to-r from-indigo-500 to-purple-500 text-white rounded border-0 font-medium shadow-sm">
                干货型
              </span>{' '}
              风格，语气保持{' '}
              <span className="px-2 py-0.5 bg-gradient-to-r from-purple-500 to-indigo-500 text-white rounded border-0 font-medium shadow-sm">
                专业但不生硬
              </span>
              。
            </div>

            {/* Login Status */}
            <div>
              <div className="text-sm font-medium text-notion-text-secondary mb-3">
                登录状态
              </div>
              <div className="flex gap-3 flex-wrap">
                {getStatusBadge(loginStatus.xhs, '小红书主站')}
                {getStatusBadge(loginStatus.creator, '创作者中心')}
              </div>
            </div>

            {/* QR Codes */}
            {(qrCodes.xhs || qrCodes.creator) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {qrCodes.xhs && (
                  <div className="border border-notion-border rounded-lg p-4 bg-white">
                    <h3 className="text-sm font-medium text-notion-text-primary mb-3">
                      小红书主站登录
                    </h3>
                    <div className="flex flex-col items-center">
                      <img
                        src={qrCodes.xhs}
                        alt="XHS QR Code"
                        className="w-48 h-48 mb-2"
                      />
                      <div className="text-sm text-notion-text-secondary mb-2">
                        {qrCountdowns.xhs}秒后刷新
                      </div>
                      <button
                        onClick={() => refreshQRCode('xhs')}
                        className="px-3 py-1.5 text-sm bg-notion-surface hover:bg-notion-hover rounded-md transition-colors font-medium"
                      >
                        立即刷新
                      </button>
                    </div>
                  </div>
                )}

                {qrCodes.creator && (
                  <div className="border border-notion-border rounded-lg p-4 bg-white">
                    <h3 className="text-sm font-medium text-notion-text-primary mb-3">
                      创作者中心登录
                    </h3>
                    <div className="flex flex-col items-center">
                      <img
                        src={qrCodes.creator}
                        alt="Creator QR Code"
                        className="w-48 h-48 mb-2"
                      />
                      <div className="text-sm text-notion-text-secondary mb-2">
                        {qrCountdowns.creator}秒后刷新
                      </div>
                      <button
                        onClick={() => refreshQRCode('creator')}
                        className="px-3 py-1.5 text-sm bg-notion-surface hover:bg-notion-hover rounded-md transition-colors font-medium"
                      >
                        立即刷新
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Start Button */}
            <button
              onClick={handleStartWorkflow}
              disabled={!canStart}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-lg font-medium transition-all duration-150 ${
                canStart
                  ? 'bg-notion-text-primary text-white hover:bg-notion-text-secondary active:scale-[0.98] shadow-notion'
                  : 'bg-notion-surface text-notion-text-tertiary cursor-not-allowed border border-notion-border'
              }`}
            >
              <Play size={16} fill={canStart ? 'white' : 'none'} />
              <span>开始智能生成</span>
            </button>
          </div>
        </div>
      )}

      {/* Processing State */}
      {state.isRunning && (
        <div className="bg-notion-surface p-6 rounded-xl border border-notion-border-light space-y-4">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2 text-notion-text-primary font-medium">
              <Loader2 size={16} className="animate-spin text-notion-accent" />
              AI 正在流水线生产中...
            </div>
            <span className="text-xs text-notion-text-tertiary font-mono">
              {state.progress}%
            </span>
          </div>

          <div className="w-full h-2 bg-notion-hover rounded-full overflow-hidden relative">
            <div
              className="h-full bg-gradient-to-r from-indigo-500 to-purple-600 transition-all duration-300 animate-shimmer"
              style={{ width: `${state.progress}%` }}
            />
          </div>

          {state.currentStep && (
            <div className="text-sm text-notion-text-secondary">
              {state.currentStep}
            </div>
          )}

          {/* Logs */}
          <div className="border border-notion-border rounded-lg p-4 max-h-64 overflow-y-auto bg-white">
            <div className="space-y-1 font-mono text-xs">
              {state.logs.map((log, index) => (
                <div key={index} className={getLogColor(log.type)}>
                  [{log.timestamp}] {log.message}
                </div>
              ))}
            </div>
          </div>

          <button
            onClick={stopWorkflow}
            className="px-4 py-2 border border-red-200 text-red-600 rounded-lg hover:bg-red-50 transition-colors font-medium text-sm"
          >
            停止执行
          </button>
        </div>
      )}

      {/* Completed State */}
      {state.result && (
        <div className="animate-in fade-in slide-in-from-bottom-2 duration-500">
          {state.result.success ? (
            <div className="bg-green-50 border border-green-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2 text-green-700 font-medium text-lg">
                <CheckCircle2 size={20} />
                内容已就绪
              </div>

              {state.result.videoPath && (
                <div className="bg-white border border-notion-border rounded-lg overflow-hidden shadow-notion-md">
                  <div className="aspect-video bg-black flex items-center justify-center relative group">
                    <video
                      src={`http://localhost:8200/api/library/segment-file?path=${encodeURIComponent(
                        state.result.videoPath
                      )}`}
                      controls
                      className="w-full h-full"
                    />
                  </div>
                </div>
              )}

              {state.result.script && (
                <div className="bg-white border border-notion-border rounded-lg p-4">
                  <div className="text-xs font-semibold text-notion-text-tertiary uppercase tracking-wider mb-2">
                    生成文案
                  </div>
                  <p className="text-notion-text-primary leading-relaxed italic border-l-4 border-green-200 pl-4">
                    {state.result.script}
                  </p>
                </div>
              )}

              <div className="flex gap-3">
                <button className="flex-1 bg-gradient-to-r from-indigo-500 to-purple-600 text-white py-2.5 rounded-lg hover:from-indigo-600 hover:to-purple-700 transition-all duration-300 font-medium flex items-center justify-center gap-2 shadow-glow hover:shadow-glow-lg">
                  <ExternalLink size={16} />
                  立即发布
                </button>
                <button
                  onClick={() => handleStartWorkflow()}
                  className="px-4 py-2.5 border border-notion-border rounded-lg hover:bg-notion-hover transition-colors text-notion-text-primary font-medium"
                >
                  重新生成
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-red-50 border border-red-200 rounded-xl p-6">
              <div className="flex items-center gap-2 text-red-700 font-medium text-lg mb-2">
                <XCircle size={20} />
                工作流失败
              </div>
              <p className="text-red-600">{state.result.error}</p>
              <button
                onClick={() => handleStartWorkflow()}
                className="mt-4 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors font-medium"
              >
                重试
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
