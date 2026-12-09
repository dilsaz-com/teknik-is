import {buildSites, readCatalog} from '../src/catalog.js';
import {makeServer} from '../src/http.js';
const id = process.argv[2];
const sites = buildSites(readCatalog(), id);
const publication = [...sites.values()].find(site => site.publication.id === id)?.publication;
if (!publication) {
  console.error('Kullanım: npm run preview -- <yayın-kimliği>');
  process.exit(1);
}
const port = Number(process.env.PORT || 8080);
makeServer(sites, publication.domain).listen(port, '127.0.0.1', () =>
  console.log(publication.domain, 'yerel önizleme: http://127.0.0.1:' + port));
