import { ConfigStudio } from '@codex-config-studio/ui';
import React from 'react';
import { createRoot } from 'react-dom/client';

const root = document.getElementById('root');
if (!root) throw new Error('Desktop renderer root is missing.');
createRoot(root).render(<React.StrictMode><ConfigStudio /></React.StrictMode>);
