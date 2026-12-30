import { createContext, useContext, useState, useCallback, useRef } from 'react';
import { IconClose } from './Icons';
import './Toast.css';

const ToastContext = createContext({ notify: () => {} });

let nextId = 1;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timersRef = useRef(new Map());

  const dismiss = useCallback((id) => {
    const t = timersRef.current.get(id);
    if (t) {
      clearTimeout(t);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const scheduleDismiss = useCallback(
    (id, ms) => {
      if (!ms) return;
      const timer = setTimeout(() => dismiss(id), ms);
      timersRef.current.set(id, timer);
    },
    [dismiss]
  );

  const pauseTimer = useCallback((id) => {
    const t = timersRef.current.get(id);
    if (t) {
      clearTimeout(t);
      timersRef.current.delete(id);
    }
  }, []);

  const notify = useCallback(
    (message, variant = 'info', durationMs = 5000) => {
      const id = nextId++;
      setToasts((prev) => [...prev.slice(-3), { id, message, variant, durationMs }]);
      scheduleDismiss(id, durationMs);
      return id;
    },
    [scheduleDismiss]
  );

  return (
    <ToastContext.Provider value={{ notify, dismiss }}>
      {children}
      <div
        role="region"
        aria-label="Notifications"
        aria-live="polite"
        className="toast-stack"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`toast-item toast-${t.variant}`}
            onMouseEnter={() => pauseTimer(t.id)}
            onMouseLeave={() => scheduleDismiss(t.id, 3000)}
            onFocus={() => pauseTimer(t.id)}
            onBlur={() => scheduleDismiss(t.id, 3000)}
          >
            <span className="toast-text">{t.message}</span>
            <button
              type="button"
              className="toast-close"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss notification"
            >
              <IconClose size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
