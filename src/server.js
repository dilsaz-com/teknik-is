import {buildSites, readCatalog} from './catalog.js';
import {makeServer} from './http.js';
const port = Number(process.env.PORT || 8080);
makeServer(buildSites(readCatalog())).listen(port, '0.0.0.0', () => console.log('HTTP dinleniyor, port', port));
