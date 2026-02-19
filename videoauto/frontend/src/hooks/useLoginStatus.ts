import { useState, useEffect, useCallback, useRef } from 'react';
import { autoPublishService } from '../services/autoPublishService';
import type { LoginStatus } from '../types/autoPublish';

export function useLoginStatus() {
  const [loginStatus, setLoginStatus] = useState<LoginStatus>({
    xhs: false,
    creator: false,
  });
  const [qrCodes, setQrCodes] = useState<{
    xhs: string | null;
    creator: string | null;
  }>({
    xhs: null,
    creator: null,
  });
  const [qrCountdowns, setQrCountdowns] = useState<{
    xhs: number;
    creator: number;
  }>({
    xhs: 30,
    creator: 30,
  });
  const [checking, setChecking] = useState(false);

  const qrIntervalsRef = useRef<{
    xhs: NodeJS.Timeout | null;
    creator: NodeJS.Timeout | null;
  }>({
    xhs: null,
    creator: null,
  });

  const loginPollIntervalsRef = useRef<{
    xhs: NodeJS.Timeout | null;
    creator: NodeJS.Timeout | null;
  }>({
    xhs: null,
    creator: null,
  });

  const checkLoginStatus = useCallback(async () => {
    setChecking(true);

    const xhsResult = await autoPublishService.checkXHSLogin();
    if (xhsResult.success && xhsResult.isLoggedIn) {
      setLoginStatus((prev) => ({ ...prev, xhs: true }));
    } else {
      setLoginStatus((prev) => ({ ...prev, xhs: false }));
      await fetchXHSQRCode();
    }

    const creatorResult = await autoPublishService.checkCreatorLogin();
    if (creatorResult.success && creatorResult.isLoggedIn) {
      setLoginStatus((prev) => ({ ...prev, creator: true }));
    } else {
      setLoginStatus((prev) => ({ ...prev, creator: false }));
      await fetchCreatorQRCode();
    }

    setChecking(false);
  }, []);

  const fetchXHSQRCode = useCallback(async () => {
    const result = await autoPublishService.getXHSQRCode();
    if (result.success && result.qrCodeUrl) {
      setQrCodes((prev) => ({ ...prev, xhs: result.qrCodeUrl! }));
      startQRCountdown('xhs');
      startLoginPolling('xhs');
    }
  }, []);

  const fetchCreatorQRCode = useCallback(async () => {
    const result = await autoPublishService.getCreatorQRCode();
    if (result.success && result.qrCodeUrl) {
      setQrCodes((prev) => ({ ...prev, creator: result.qrCodeUrl! }));
      startQRCountdown('creator');
      startLoginPolling('creator');
    }
  }, []);

  const startQRCountdown = useCallback((type: 'xhs' | 'creator') => {
    if (qrIntervalsRef.current[type]) {
      clearInterval(qrIntervalsRef.current[type]!);
    }

    setQrCountdowns((prev) => ({ ...prev, [type]: 30 }));

    qrIntervalsRef.current[type] = setInterval(() => {
      setQrCountdowns((prev) => {
        const newCountdown = prev[type] - 1;
        if (newCountdown <= 0) {
          if (type === 'xhs') {
            fetchXHSQRCode();
          } else {
            fetchCreatorQRCode();
          }
          return { ...prev, [type]: 30 };
        }
        return { ...prev, [type]: newCountdown };
      });
    }, 1000);
  }, [fetchXHSQRCode, fetchCreatorQRCode]);

  const startLoginPolling = useCallback((type: 'xhs' | 'creator') => {
    if (loginPollIntervalsRef.current[type]) {
      clearInterval(loginPollIntervalsRef.current[type]!);
    }

    let checkCount = 0;
    const maxChecks = 60;

    loginPollIntervalsRef.current[type] = setInterval(async () => {
      checkCount++;

      const result = type === 'xhs'
        ? await autoPublishService.checkXHSLogin()
        : await autoPublishService.checkCreatorLogin();

      if (result.success && result.isLoggedIn) {
        console.log(`✅ [${type}] 登录成功！`);
        setLoginStatus((prev) => ({ ...prev, [type]: true }));
        setQrCodes((prev) => ({ ...prev, [type]: null }));

        if (qrIntervalsRef.current[type]) {
          clearInterval(qrIntervalsRef.current[type]!);
          qrIntervalsRef.current[type] = null;
        }
        if (loginPollIntervalsRef.current[type]) {
          clearInterval(loginPollIntervalsRef.current[type]!);
          loginPollIntervalsRef.current[type] = null;
        }
      } else if (checkCount >= maxChecks) {
        console.log(`⏱️ [${type}] 登录轮询超时`);
        if (loginPollIntervalsRef.current[type]) {
          clearInterval(loginPollIntervalsRef.current[type]!);
          loginPollIntervalsRef.current[type] = null;
        }
      }
    }, 2000);
  }, []);

  useEffect(() => {
    return () => {
      Object.values(qrIntervalsRef.current).forEach((interval) => {
        if (interval) clearInterval(interval);
      });
      Object.values(loginPollIntervalsRef.current).forEach((interval) => {
        if (interval) clearInterval(interval);
      });
    };
  }, []);

  return {
    loginStatus,
    qrCodes,
    qrCountdowns,
    checking,
    checkLoginStatus,
    refreshQRCode: (type: 'xhs' | 'creator') => {
      if (type === 'xhs') {
        fetchXHSQRCode();
      } else {
        fetchCreatorQRCode();
      }
    },
  };
}
