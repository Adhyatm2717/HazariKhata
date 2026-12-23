import { createRoot } from 'react-dom/client';
import '@fontsource/noto-sans/latin-400.css';
import '@fontsource/noto-sans/latin-600.css';
import '@fontsource/noto-sans/latin-700.css';
import '@fontsource/noto-sans/devanagari-400.css';
import '@fontsource/noto-sans/devanagari-600.css';
import './style.css';
import { App } from './App.js';
import { LaunchScreen } from './LaunchScreen.js';

createRoot(document.getElementById('root')!).render(<LaunchScreen><App /></LaunchScreen>);
