import React from 'react';
import { createRoot } from 'react-dom/client';
import Workspace from './cloud/Workspace';
import { initPerf } from './perf';
import './styles.css';

// Профиль качества применяется до первого кадра: на слабых машинах тяжёлые
// эффекты (размытие панелей, декоративные анимации) не включаются вовсе.
initPerf();

// PWA: офлайн-режим и установка приложения (Android-планшеты, десктоп).
// Service worker кэширует оболочку и статику (см. public/sw.js).
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* приватный режим и т.п. */ });
  });
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Workspace />
  </React.StrictMode>
);
