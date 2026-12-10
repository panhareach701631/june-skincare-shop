import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getApiError } from '../api/client';
import {
  getTelegramInitData,
  initTelegramMiniApp,
  isInsideTelegramMiniApp,
} from '../services/telegramWebApp';

const CustomerAuthContext = createContext(null);

export function CustomerAuthProvider({ children }) {
  const [customer, setCustomer] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isTelegramMiniApp, setIsTelegramMiniApp] = useState(false);
  const [telegramAuthenticating, setTelegramAuthenticating] = useState(false);
  const [authError, setAuthError] = useState('');

  const refreshProfile = useCallback(async () => {
    const token = localStorage.getItem('june_customer_token');
    if (!token) {
      setCustomer(null);
      return null;
    }
    try {
      const { data } = await api.get('/auth/me');
      setCustomer(data.customer);
      return data.customer;
    } catch (_) {
      localStorage.removeItem('june_customer_token');
      setCustomer(null);
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function bootstrapAuth() {
      const inMiniApp = initTelegramMiniApp() || isInsideTelegramMiniApp();
      if (active) setIsTelegramMiniApp(inMiniApp);

      const rawInitData = getTelegramInitData();

      // Inside Telegram Mini App: always authenticate via backend cryptographic initData verification
      if (inMiniApp && rawInitData) {
        if (active) setTelegramAuthenticating(true);
        try {
          const { data } = await api.post('/auth/telegram-miniapp', { initData: rawInitData });
          if (active) {
            localStorage.setItem('june_customer_token', data.token);
            setCustomer(data.customer);
            setAuthError('');
          }
        } catch (err) {
          if (active) {
            setAuthError(getApiError(err, 'Telegram sign-in could not be verified.'));
            localStorage.removeItem('june_customer_token');
            setCustomer(null);
          }
        } finally {
          if (active) {
            setTelegramAuthenticating(false);
            setLoading(false);
          }
        }
        return;
      }

      // Standard web browser: check stored customer session if present
      const token = localStorage.getItem('june_customer_token');
      if (!token) {
        if (active) setLoading(false);
        return;
      }

      try {
        const { data } = await api.get('/auth/me');
        if (active) setCustomer(data.customer);
      } catch (_) {
        localStorage.removeItem('june_customer_token');
        if (active) setCustomer(null);
      } finally {
        if (active) setLoading(false);
      }
    }

    bootstrapAuth();
    return () => {
      active = false;
    };
  }, []);

  const loginWithTelegramMiniApp = useCallback(async () => {
    const rawInitData = getTelegramInitData();
    if (!rawInitData) {
      throw new Error('Please open this shop inside Telegram Mini App to use one-tap Telegram login.');
    }
    setTelegramAuthenticating(true);
    try {
      const { data } = await api.post('/auth/telegram-miniapp', { initData: rawInitData });
      localStorage.setItem('june_customer_token', data.token);
      setCustomer(data.customer);
      setAuthError('');
      return data.customer;
    } catch (err) {
      const msg = getApiError(err, 'Telegram sign-in could not be verified.');
      setAuthError(msg);
      throw new Error(msg);
    } finally {
      setTelegramAuthenticating(false);
    }
  }, []);

  const login = async (identifier, password) => {
    const { data } = await api.post('/auth/login', { identifier, password });
    localStorage.setItem('june_customer_token', data.token);
    setCustomer(data.customer);
    setAuthError('');
    return data.customer;
  };

  const register = async ({ full_name, email, phone, password }) => {
    const { data } = await api.post('/auth/register', { full_name, email, phone, password });
    localStorage.setItem('june_customer_token', data.token);
    setCustomer(data.customer);
    setAuthError('');
    return data.customer;
  };

  const updateProfile = async (payload) => {
    const { data } = await api.put('/auth/profile', payload);
    setCustomer(data.customer);
    return data.customer;
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch (_) {
      // Clear local token even if session already expired
    } finally {
      localStorage.removeItem('june_customer_token');
      setCustomer(null);
    }
  };

  const logoutAll = async () => {
    try {
      await api.post('/auth/logout-all');
    } catch (_) {
      // noop
    } finally {
      localStorage.removeItem('june_customer_token');
      setCustomer(null);
    }
  };

  return (
    <CustomerAuthContext.Provider
      value={{
        customer,
        loading,
        isTelegramMiniApp,
        telegramAuthenticating,
        authError,
        login,
        loginWithTelegramMiniApp,
        register,
        updateProfile,
        logout,
        logoutAll,
        refreshProfile,
      }}
    >
      {children}
    </CustomerAuthContext.Provider>
  );
}

export function useCustomerAuth() {
  const ctx = useContext(CustomerAuthContext);
  if (!ctx) throw new Error('useCustomerAuth must be used within CustomerAuthProvider');
  return ctx;
}
