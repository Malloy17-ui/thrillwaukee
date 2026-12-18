import { getStore } from '@netlify/blobs';
import { makeHandler } from '../lib/performance-store.mjs';

export default makeHandler(() => getStore({ name: 'thrillwaukee-admin-performance', consistency: 'strong' }));
