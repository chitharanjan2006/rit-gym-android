import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { applyAppTheme, getSavedTheme } from './utils/themes.js';
import './style.css';

applyAppTheme(getSavedTheme());

createRoot(document.getElementById('root')).render(<App />);
