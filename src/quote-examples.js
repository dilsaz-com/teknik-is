// The index follows quoteFields. Map-only stops are selected, never typed.
const examples={
  'sihhi-tesisat':['Mutfak, evye altı','Musluğu açınca'],
  'elektrik-ustasi':['Salon prizleri','Sigorta atıyor'],
  'yol-yardim':['Fiat Egea'],
  'motosiklet-tamircisi':['Honda PCX 125','12.000 km'],
  'motosiklet-yardim':['Yamaha NMAX','Marş basmıyor'],
  'motosiklet-yol-yardim':['Honda Activa','Tarsus yönü'],
  'guvenlik-kamerasi':['4 kamera montajı','Dükkân girişi'],
  'celik-konstruksiyon':['200 m² depo','Proje hazır'],
  'profil-dograma':['2 çelik kapı','Bahçe girişi'],
  'endustriyel-borulama':['Buhar hattı','Flanşta kaçak'],
  'kazan-dairesi':['12 daireli bina','Kazan değişimi'],
  'endustriyel-bakim':['Depo rampası','Pazar günü kaynak']
};

export function quoteExample(serviceId,index){
  const example=examples[serviceId]?.[index];
  return example?'Örn. '+example:'';
}
