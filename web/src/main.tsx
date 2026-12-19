import '@fontsource/grenze/500.css';
import '@fontsource/grenze/700.css';
import '@fontsource-variable/atkinson-hyperlegible-next/wght.css';
import './ui/tokens.css';
import './ui/ui.css';
import './screens/screens.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';

// Each screen puts itself back where it was.
history.scrollRestoration = 'manual';

createRoot(document.getElementById('root')!).render(<App />);
