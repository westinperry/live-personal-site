import { publicLogs, publicPhotos, siteSettings } from '$lib/server/repositories/public';
export async function load() { const [photos,logs,settings]=await Promise.all([publicPhotos(3),publicLogs(5),siteSettings()]); return {photos,logs,settings}; }
