import { readCatalog, validateCatalog } from '../src/catalog.js';
try {
  const {services, regions, publications} = validateCatalog(readCatalog());
  console.log('Katalog geçerli. %d hizmet, %d bölge, %d aktif yayın.', services.length, regions.length, publications.filter(p => p.status === 'active').length);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
