import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { boot } from './mx';
import './styles.css';

createRoot(document.getElementById('root')!).render(<App />);
void boot();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('/sw.js');
}
