/** The filament container. */
import { serve } from '../common/server.js';
import { filamentApp } from './server.js';

void serve(filamentApp(), 'filament');
