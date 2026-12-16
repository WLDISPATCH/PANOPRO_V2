import '@photo-sphere-viewer/core/index.css';
import '@photo-sphere-viewer/markers-plugin/index.css';
import './style.css';
import './pano-overlays-page.css';
import { mountPanoOverlay } from './app';

mountPanoOverlay(document.getElementById('app')!);
