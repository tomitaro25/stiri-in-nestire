// --- Utilitare de curatare text ---
function stripCData(str) {
  return str.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}
const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  icirc: '\u00ee', Icirc: '\u00ce', acirc: '\u00e2', Acirc: '\u00c2', atilde: '\u00e3', ntilde: '\u00f1',
  mdash: '\u2014', ndash: '\u2013', hellip: '\u2026', shy: '\u00ad', middot: '\u00b7', bull: '\u2022',
  lsquo: '\u2018', rsquo: '\u2019', sbquo: '\u201a', ldquo: '\u201c', rdquo: '\u201d', bdquo: '\u201e',
  laquo: '\u00ab', raquo: '\u00bb', lsaquo: '\u2039', rsaquo: '\u203a',
  eacute: '\u00e9', egrave: '\u00e8', ecirc: '\u00ea', euml: '\u00eb', Eacute: '\u00c9', Egrave: '\u00c8',
  agrave: '\u00e0', aacute: '\u00e1', auml: '\u00e4', Agrave: '\u00c0', Auml: '\u00c4',
  ccedil: '\u00e7', Ccedil: '\u00c7', ocirc: '\u00f4', ouml: '\u00f6', Ouml: '\u00d6', oelig: '\u0153',
  ucirc: '\u00fb', ugrave: '\u00f9', uuml: '\u00fc', Uuml: '\u00dc', iuml: '\u00ef', szlig: '\u00df',
  euro: '\u20ac', pound: '\u00a3', copy: '\u00a9', reg: '\u00ae', trade: '\u2122', deg: '\u00b0', times: '\u00d7',
  iacute: '\u00ed', oacute: '\u00f3', uacute: '\u00fa', yacute: '\u00fd', Aacute: '\u00c1', Iacute: '\u00cd',
  Oacute: '\u00d3', Uacute: '\u00da', aring: '\u00e5', Aring: '\u00c5', aelig: '\u00e6', AElig: '\u00c6',
  oslash: '\u00f8', Oslash: '\u00d8', otilde: '\u00f5', ograve: '\u00f2', igrave: '\u00ec', Ecirc: '\u00ca', Ocirc: '\u00d4',
  OElig: '\u0152', abreve: '\u0103', Abreve: '\u0102', scedil: '\u015f', Scedil: '\u015e', tcedil: '\u0163', Tcedil: '\u0162',
  scaron: '\u0161', Scaron: '\u0160', larr: '\u2190', rarr: '\u2192', frac12: '\u00bd', frac14: '\u00bc', sup2: '\u00b2',
  ensp: ' ', emsp: ' ', thinsp: ' ', zwnj: '', zwj: '', minus: '\u2212', plusmn: '\u00b1', sect: '\u00a7'
};

// Un singur pas de decodare. String.fromCodePoint (nu fromCharCode) ca emoji-urile
// (&#128308; etc.) sa nu iasa stricate.
function decodeEntitiesOnce(str) {
  return str.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, code) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return n > 0 && n <= 0x10FFFF ? String.fromCodePoint(n) : match;
    }
    return NAMED_ENTITIES[code] ?? match;
  });
}
// Doi pasi, intentionat: multe feed-uri RSS codifica de doua ori (ex. "&amp;#8217;" in titlu),
// iar decodarea veche facea la fel; textul ajunge oricum "escaped" in aplicatie.
function decodeEntities(str) {
  return decodeEntitiesOnce(decodeEntitiesOnce(str));
}
function clean(str) {
  return decodeEntities(stripCData(str)).trim();
}

// Cod JavaScript ajuns in text (ex. scripturi de grafice incorporate in articol)
function looksLikeCode(paragraph) {
  return /^!?\s*function\s*\(|document\.getElementById|window\[|\bvar \w+=|=>\s*\{/.test(paragraph);
}
// Fragmente scurte care nu sunt propozitii (nume de autor, etichete, legende). Se aplica DUPA
// cleanArticleParagraphs, ca o eticheta "CITEȘTE ȘI:" sa poata scoate si titlul de sub ea.
function looksLikeJunk(paragraph) {
  if (paragraph.length < 160 && !/[^.][.]$/.test(paragraph)
    && /^(Watch|Listen|Read more|Media caption|Image caption|You may also be interested in|Go to|Follow us on)\b/i.test(paragraph)) {
    return true;
  }
  if (/^external$/i.test(paragraph)) return true;
  if (looksLikeCode(paragraph)) return true;
  if (paragraph.length >= 100 || /[.!?…"”»]$/.test(paragraph)) return false;
  // citat cu ghilimele simple (presa engleza) sau punct dintr-o lista numerotata
  if (/^[‘'].+[’']$/.test(paragraph) || (/^\d{1,2}[.)]\s/.test(paragraph) && paragraph.length >= 25)) return false;
  // "Ministrul a transmis următoarele:", "(...) a spus el (foto)": propozitii reale, nu etichete
  return !(paragraph.length >= 25 && /[:;)’]$/.test(paragraph));
}

// --- Sursele active ---
// Fiecare sursa are metadate: country (cod de tara: RO, GB, FR, DE, US, EU, QA...),
// category si lang - folosite de aplicatie pentru gruparea din panoul de filtre
// (orice tara diferita de RO apare la Internațional, cu exceptia IT/Tech).

// Incearca sa gaseasca o imagine pentru un <item>, din formatele RSS uzuale: media:content /
// media:thumbnail, enclosure si, ca ultima varianta, primul <img> din continutul HTML (si cand
// HTML-ul e scris cu &lt;img ...&gt;). Dintre mai multe marimi alege cea mai mica de cel putin
// MIN_IMAGE_WIDTH pixeli (clara pe telefon, dar usoara), altfel pe cea mai mare.
const MIN_IMAGE_WIDTH = 300;
function tagAttr(tag, name) {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i'));
  return m ? m[1] : '';
}
function isMediaImage(tag) {
  const type = tagAttr(tag, 'type'), medium = tagAttr(tag, 'medium');
  return !/^(video|audio|document|executable)$/i.test(medium) && !(type && !/^image\//i.test(type));
}
function extractImageFromBlock(block) {
  const thumbs = (block.match(/<media:thumbnail\b[^>]*>/gi) || []).filter(t => tagAttr(t, 'url'));
  const contents = (block.match(/<media:content\b[^>]*>/gi) || []).filter(t => tagAttr(t, 'url') && isMediaImage(t));
  const sized = [...thumbs, ...contents]
    .map(t => ({ url: tagAttr(t, 'url'), width: parseInt(tagAttr(t, 'width'), 10) || 0 }))
    .filter(t => t.width > 1)
    .sort((a, b) => a.width - b.width);
  const unsized = thumbs.find(t => !tagAttr(t, 'width')) || contents.find(t => !tagAttr(t, 'width'));
  const wideEnough = sized.find(t => t.width >= MIN_IMAGE_WIDTH);
  if (wideEnough) return wideEnough.url;
  if (unsized) return tagAttr(unsized, 'url');
  if (sized.length) return sized[sized.length - 1].url;

  const enclosure = (block.match(/<enclosure\b[^>]*>/gi) || []).find(t => tagAttr(t, 'url')
    && (/^image\//i.test(tagAttr(t, 'type')) || (!tagAttr(t, 'type') && /\.(jpe?g|png|webp|gif)(\?|$)/i.test(tagAttr(t, 'url')))));
  if (enclosure) return tagAttr(enclosure, 'url');

  // Sarim peste pixelii de statistica (1x1)
  const firstImg = html => (html.match(/<img\b[^>]*>/gi) || [])
    .filter(t => !/\s(width|height)\s*=\s*["']?[01](px)?["'\s>\/]/i.test(t))
    .map(t => [tagAttr(t, 'src'), tagAttr(t, 'data-src'), tagAttr(t, 'data-lazy-src')].find(u => u && !u.startsWith('data:')))
    .find(Boolean);
  return firstImg(block) || (/&lt;img/i.test(block) ? firstImg(decodeEntitiesOnce(block)) : null) || null;
}

// Aduce titlul si adresa pozei la o forma curata, la fel pentru toate sursele. In XML si HTML,
// "&" dintr-o adresa e scris "&amp;": nedecodat, site-urile cu adrese semnate (The Guardian) sau
// cu dimensiuni in adresa (GSP) raspund cu eroare si poza nu apare.
function normalizeItem(item) {
  const title = item.title
    .replace(/<br\b[^>]*>/gi, ' ')
    .replace(/<\/?(?:a|b|i|u|em|strong|span|sup|sub|small|mark|font)\b[^>]*>/gi, '')
    .replace(/\s+/g, ' ').trim();
  let image = null;
  if (item.image) {
    try {
      const u = new URL(clean(item.image), item.link);
      if (isHttpUrl(u.href)) image = u.href;
    } catch {}
  }
  return { ...item, title, image };
}


// Parser tolerant, folosit de aproape toate sursele: intelege RSS 2.0, RSS 1.0/RDF
// (ex. Deutsche Welle: <item rdf:about> + <dc:date>) si Atom, inclusiv titluri si
// linkuri scrise pe mai multe randuri si CDATA.
function parseAnyFeed(text, feedUrl) {
  const blocks = text.match(/<item\b[^>]*>[\s\S]*?<\/item>/g) || text.match(/<entry\b[\s\S]*?<\/entry>/g) || [];
  return blocks.map(block => {
    const title = clean(block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '');
    const link = clean(
      block.match(/<link>([\s\S]*?)<\/link>/i)?.[1]
      ?? block.match(/<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i)?.[1]
      ?? block.match(/<link\b[^>]*href=["']([^"']+)["']/i)?.[1]
      ?? block.match(/<guid\b(?![^>]*isPermaLink=["']false)[^>]*>([\s\S]*?)<\/guid>/i)?.[1]
      ?? ''
    );
    const date = clean(
      block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1]
      ?? block.match(/<dc:date>([\s\S]*?)<\/dc:date>/i)?.[1]
      ?? block.match(/<published>([\s\S]*?)<\/published>/i)?.[1]
      ?? block.match(/<updated>([\s\S]*?)<\/updated>/i)?.[1]
      ?? ''
    );
    return { title, link: absoluteUrl(link, feedUrl), date, image: extractImageFromBlock(block) };
  }).filter(i => i.title && isHttpUrl(i.link));
}

// Linkurile relative ("/stire-1") se completeaza cu adresa feed-ului
function absoluteUrl(link, base) {
  if (!link || !base || isHttpUrl(link)) return link;
  try { return new URL(link, base).href; } catch { return link; }
}

// Sursa RSS/RDF/Atom obisnuita. meta: country, category, lang (implicit 'ro') si,
// optional, skipLink (regex: linkurile care se ignora, ex. paginile video fara text).
function genericFeedSource(name, url, meta) {
  return {
    name,
    url,
    country: meta.country,
    category: meta.category,
    lang: meta.lang || 'ro',
    parse(text) {
      return parseAnyFeed(text, url)
        .filter(i => !(meta.skipLink && meta.skipLink.test(i.link)))
        .map(i => ({ ...i, source: name }));
    }
  };
}


// Feedurile Atom folosesc <entry>, <link href="..."> si <published>.
// Imaginea este luata doar din prima eticheta <img> existenta deja in feed,
// fara cereri suplimentare catre articole sau imagini.
function atomSource(name, url, meta) {
  return {
    name,
    url,
    country: meta.country,
    category: meta.category,
    lang: meta.lang || 'ro',
    parse(xmlText) {
      const blocks = xmlText.match(/<entry\b[\s\S]*?<\/entry>/g) || [];

      return blocks.map(block => {
        const title = clean(block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '');

        const link = clean(
          block.match(/<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i)?.[1]
          ?? block.match(/<link\b[^>]*href=["']([^"']+)["']/i)?.[1]
          ?? ''
        );

        const date = clean(
          block.match(/<published>([\s\S]*?)<\/published>/i)?.[1]
          ?? block.match(/<updated>([\s\S]*?)<\/updated>/i)?.[1]
          ?? ''
        );

        const content = block.match(/<content\b[^>]*>([\s\S]*?)<\/content>/i)?.[1] ?? '';
        const contentHtml = decodeEntities(content);
        const image = contentHtml.match(/<img\b[^>]*src=["']([^"']+)["']/i)?.[1] ?? null;

        return {
          title,
          link,
          date,
          image,
          source: name
        };
      }).filter(item => item.title && item.link);
    }
  };
}

// BURSA.RO declara in XML encoding="iso-8859-2". Doar aceasta sursa are
// un loader separat, astfel incat feedurile UTF-8 existente raman neatinse.
// fetchRaw() intoarce textul deja decodat corect, folosit atat de fluxul
// principal, cat si de instrumentele de depanare (?debug_source, ?debug_parsed).
function iso88592RssSource(name, url, meta) {
  return {
    name,
    url,
    country: meta.country,
    category: meta.category,
    lang: meta.lang || 'ro',
    async fetchRaw() {
      const response = await fetchWithTimeout(url, { headers: BROWSER_HEADERS });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = await response.arrayBuffer();
      return new TextDecoder('iso-8859-2').decode(buffer);
    },
    parse(xmlText) {
      const blocks = xmlText.match(/<item>[\s\S]*?<\/item>/g) || [];
      return blocks.map(block => ({
        title: clean(block.match(/<title>(.*?)<\/title>/)?.[1] ?? ''),
        link: clean(block.match(/<link>(.*?)<\/link>/)?.[1] ?? ''),
        date: clean(block.match(/<pubDate>(.*?)<\/pubDate>/)?.[1] ?? ''),
        image: extractImageFromBlock(block),
        source: name
      }));
    },
    async fetchAndParse() {
      const xmlText = await this.fetchRaw();
      return this.parse(xmlText);
    }
  };
}

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept-Language': 'ro-RO,ro;q=0.9,en;q=0.8'
};

// Variante de "identitate" testate cu ?debug_headers=<Sursa> - unele firewall-uri blocheaza
// cererile care se dau drept browser (dar nu pot rula JavaScript), si lasa sa treaca
// cititoarele RSS declarate. O sursa poate primi varianta care merge prin `headers`.
const HEADER_VARIANTS = {
  browser: BROWSER_HEADERS,
  browserFull: {
    ...BROWSER_HEADERS,
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'none'
  },
  feedReader: {
    'User-Agent': 'Feedly/1.0 (+http://www.feedly.com/fetcher.html; like FeedFetcher-Google)',
    'Accept': 'application/rss+xml, application/xml;q=0.9, */*;q=0.8'
  },
  appBot: {
    'User-Agent': 'StiriInNestire/1.0 (+https://tomitaro25.github.io/stiri-in-nestire/)',
    'Accept': 'application/rss+xml, application/xml;q=0.9, text/html;q=0.8, */*;q=0.5'
  },
  minimal: { 'Accept': '*/*' }
};

// Sursa citita cel mult o data la `minutes` minute; intre timp se refolosesc articolele
// de la ultima citire (gratuit: nu costa nici subrequest, nici scriere KV in plus).
function throttled(source, minutes) {
  return Object.assign(source, { minIntervalMs: minutes * 60 * 1000 });
}

const SOURCES = [
  {
    name: 'Digi24',
    url: 'https://www.digi24.ro/rss_files/google_news.xml',
    country: 'RO',
    category: 'Actualitati',
    parse(xmlText) {
      const blocks = xmlText.match(/<url>[\s\S]*?<\/url>/g) || [];
      return blocks.map(block => ({
        title: clean(block.match(/<news:title>(.*?)<\/news:title>/)?.[1] ?? ''),
        link: clean(block.match(/<loc>(.*?)<\/loc>/)?.[1] ?? ''),
        date: block.match(/<news:publication_date>(.*?)<\/news:publication_date>/)?.[1] ?? '',
        image: block.match(/<image:loc>(.*?)<\/image:loc>/)?.[1] ?? null,
        source: 'Digi24'
      }));
    }
  },
  genericFeedSource('BBC World', 'https://feeds.bbci.co.uk/news/world/rss.xml', { country: 'GB', category: 'Actualitati', lang: 'en' }),
  genericFeedSource('G4Media', 'https://www.g4media.ro/feed', { country: 'RO', category: 'Actualitati' }),
  genericFeedSource('Der Spiegel', 'https://www.spiegel.de/schlagzeilen/index.rss', { country: 'DE', category: 'Actualitati', lang: 'de' }),
  // Le Monde scos la 24.10.2026: pagina "Client Challenge" anti-bot + multe articole doar pentru abonati.
  genericFeedSource('France Info', 'https://www.francetvinfo.fr/titres.rss', { country: 'FR', category: 'Actualitati', lang: 'fr' }),
  genericFeedSource('Deutsche Welle (RO)', 'https://rss.dw.com/rdf/rss-rom-all', { country: 'DE', category: 'Actualitati' }),
  genericFeedSource('Le Figaro', 'https://www.lefigaro.fr/rss/figaro_actualites.xml', { country: 'FR', category: 'Actualitati', lang: 'fr' }),
  genericFeedSource('20 Minutes', 'https://www.20minutes.fr/feeds/rss-une.xml', { country: 'FR', category: 'Actualitati', lang: 'fr' }),
  genericFeedSource('Slate.fr', 'https://www.slate.fr/rss.xml', { country: 'FR', category: 'Actualitati', lang: 'fr' }),
  genericFeedSource('HuffPost France', 'https://www.huffingtonpost.fr/feeds/index.xml', { country: 'FR', category: 'Actualitati', lang: 'fr' }),
  genericFeedSource('Euronews FR', 'https://fr.euronews.com/rss', { country: 'EU', category: 'Actualitati', lang: 'fr' }),
  genericFeedSource('Euronews', 'https://www.euronews.com/rss', { country: 'EU', category: 'Actualitati', lang: 'en' }),
  genericFeedSource('Adevărul', 'https://adevarul.ro/rss', { country: 'RO', category: 'Actualitati' }),
  genericFeedSource('Factual.ro', 'https://www.factual.ro/feed/', { country: 'RO', category: 'Actualitati' }),
  genericFeedSource('Veridica', 'https://www.veridica.ro/feeds', { country: 'RO', category: 'Actualitati' }),
  genericFeedSource('Go4it', 'https://www.go4it.ro/feed/', { country: 'RO', category: 'IT' }),
  genericFeedSource('HotNews', 'https://feeds.feedburner.com/hotnews/yvoq', { country: 'RO', category: 'Actualitati' }),
  // România Liberă scoasa la 24.12.2026: articolele cer verificare Cloudflare (403 la toate identitatile).
  genericFeedSource('Snoop', 'https://snoop.ro/feed/', { country: 'RO', category: 'Actualitati' }),
  genericFeedSource('Basilica', 'https://basilica.ro/feed/', { country: 'RO', category: 'Religie' }),
  // Ziarul Lumina: firewall (AWS WAF) care da "challenge" (202) cererilor ce se dau drept browser,
  // dar lasa sa treaca un cititor RSS declarat cinstit (verificat cu ?debug_headers, 24.10.2026).
  // Publica de cateva ori pe zi, deci il citim o data la 30 de minute.
  Object.assign(throttled(genericFeedSource('Ziarul Lumina', 'https://ziarullumina.ro/rss', { country: 'RO', category: 'Religie' }), 30),
    { headers: HEADER_VARIANTS.appBot }),
  genericFeedSource('PressOne', 'https://pressone.ro/api/rss', { country: 'RO', category: 'Actualitati' }),
  genericFeedSource('Recorder', 'https://recorder.ro/feed/', { country: 'RO', category: 'Actualitati' }),
  genericFeedSource('Scena9', 'https://www.scena9.ro/feed', { country: 'RO', category: 'Cultura' }),
  genericFeedSource('Biziday', 'https://www.biziday.ro/feed/', { country: 'RO', category: 'Actualitati' }),
  genericFeedSource('Ziare.com', 'https://www.ziare.com/rss/actualitate.xml', { country: 'RO', category: 'Actualitati' }),
  genericFeedSource('Descopera', 'https://www.descopera.ro/feed/', { country: 'RO', category: 'Cultura' }),
  atomSource('The Conversation', 'https://theconversation.com/us/technology/articles.atom', { country: 'US', category: 'Cultura', lang: 'en' }),
  genericFeedSource('XDA Developers', 'https://www.xda-developers.com/feed/', { country: 'US', category: 'IT', lang: 'en' }),
  genericFeedSource('TechCrunch', 'https://techcrunch.com/feed/', { country: 'US', category: 'IT', lang: 'en' }),
  genericFeedSource('Ars Technica', 'https://arstechnica.com/feed/', { country: 'US', category: 'IT', lang: 'en' }),
  genericFeedSource('Digi Sport', 'https://digisport.ro/rss/', { country: 'RO', category: 'Sport' }),
  genericFeedSource('GSP', 'https://www.gsp.ro/rss.xml', { country: 'RO', category: 'Sport' }),
  genericFeedSource('StartupCafe', 'https://startupcafe.ro/feed', { country: 'RO', category: 'Financiar' }),
  genericFeedSource('Profit.ro', 'https://www.profit.ro/rss', { country: 'RO', category: 'Financiar' }),
  // BURSA.RO limiteaza cererile dese (HTTP 429), deci o citim mai rar.
  // Dupa miezul noptii, BURSA trimite titlurile de ieri cu data de azi (deci "din viitor")
  Object.assign(throttled(iso88592RssSource('BURSA.RO', 'https://www.bursa.ro/titluri-bursa.xml', { country: 'RO', category: 'Financiar' }), 15),
    { futureMeansYesterday: true }),
  // Adaugate 11.10.2026 (feed-uri verificate, acces liber, fara abonament):
  genericFeedSource('Context.ro', 'https://context.ro/feed/', { country: 'RO', category: 'Actualitati' }),
  genericFeedSource('Buletin de București', 'https://buletin.de/bucuresti/feed/', { country: 'RO', category: 'Actualitati' }),
  genericFeedSource('The Guardian', 'https://www.theguardian.com/world/rss', { country: 'GB', category: 'Actualitati', lang: 'en' }),
  genericFeedSource('Al Jazeera', 'https://www.aljazeera.com/xml/rss/all.xml', { country: 'QA', category: 'Actualitati', lang: 'en', skipLink: /aljazeera\.com\/(video|podcasts?|gallery|program)\// }), // fara text de citit
  {
    // Historia.ro nu are RSS activ (cel vechi era abandonat din 2020) - citim direct pagina de
    // Actualitate. Fiecare articol e intr-un <div class="entry"> cu un link cu clasa "title" si o
    // poza width="700". Data nu se vede in lista, dar e in datele JSON de la finalul paginii
    // ("published_at", inaintea adresei articolului); fara ea se foloseste "prima data vazut".
    name: 'Historia',
    url: 'https://historia.ro/sectiune/actualitate',
    country: 'RO',
    category: 'Cultura',
    parse(html) {
      return html.split(/(?=<div class="entry )/).slice(1).map(entry => {
        const t = entry.match(/<a class="title\b[^"]*" href="(https:\/\/historia\.ro\/sectiune\/actualitate\/[^"]+)"[^>]*>([^<]+)<\/a>/);
        if (!t) return null;
        const at = html.indexOf(`"url":"${t[1]}"`);
        const dates = at < 0 ? [] : [...html.slice(Math.max(0, at - 8000), at).matchAll(/"(published_at|url)":"([^"]+)"/g)];
        const last = dates.filter(m => m[1] === 'published_at' || m[2].includes('/sectiune/')).pop();
        return {
          title: clean(t[2]),
          link: t[1],
          date: last && last[1] === 'published_at' ? last[2] : '',
          image: entry.match(/<img src="(https:\/\/cdn\.adh\.reperio\.news\/[^"]+)"[^>]*width="700"/)?.[1] ?? null,
          source: 'Historia'
        };
      }).filter(Boolean);
    }
  },
  {
    // Republica.ro nu are RSS deloc - citim direct pagina principala (structura din dec. 2026):
    // fiecare articol e un <article class="post"> cu titlul in h2.post__title si data in
    // time.post__time. Caruselul de sus (article.rec__slide) are articole vechi si se ignora.
    name: 'Republica',
    url: 'https://republica.ro/',
    country: 'RO',
    category: 'Actualitati',
    parse(html) {
      const blocks = html.match(/<article class="post\b[\s\S]*?<\/article>/g) || [];
      return blocks.map(block => {
        const t = block.match(/<h2 class="post__title"[^>]*>\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
        if (!t) return null;
        return {
          title: clean(t[2]),
          link: new URL(clean(t[1]), 'https://republica.ro/').href,
          date: block.match(/<time\b[^>]*datetime="([^"]+)"/)?.[1] ?? '',
          image: block.match(/class="post__media"[\s\S]*?<img\b[^>]*?\ssrc="([^"]+)"/)?.[1] ?? null,
          source: 'Republica'
        };
      }).filter(Boolean);
    }
  }
];

// --- Extragere articol complet ---
// Fiecare domeniu are o LISTA de "grupuri" de selectoare. Grupurile se incearca
// pe rand, pana unul gaseste ceva; in interiorul unui grup, TOATE selectoarele
// se aplica IMPREUNA, in aceeasi trecere (utile cand textul e impartit intre
// tag-uri diferite, ex. un <h4> de rezumat + <p> pentru restul articolului).
const ARTICLE_EXTRACTORS = {
  'digi24.ro': [['.entry p']],
  'g4media.ro': [['.single__text p']],
  'go4it.ro': [['.single__content p']],
  'descopera.ro': [['.single__content p']],
  'republica.ro': [['.article-text p']],
  'ziare.com': [['.news__content p']],
  'historia.ro': [['.body p']],
  // Profit.ro: textul e in <div class="art-content">; casetele "CITESTE SI" si reclamele
  // dintre paragrafe sunt <span>/<div>, deci nu intra in text.
  'profit.ro': [['.art-content p']],
  // Ziarul Lumina: pagina are multe casete <article> cu alte articole (div.related); textul
  // articolului propriu-zis e in div#article > div.text (verificat 24.10.2026 pe doua rubrici).
  'ziarullumina.ro': [['#article .text p'], ['.text p']],
  // Surse noi: selector precis intai, apoi cel generic ca rezerva.
  // Verificate cu ?debug_extract la 24.10.2026:
  'context.ro': [['.post-content p'], ['main p']], // in 'main' intra si comentariile
  'buletin.de': [['article p'], ['main p']],
  'theguardian.com': [['article p'], ['main p']],
  // In "article p" / "main p" intra si casetele de newsletter sau rezumatele altor articole
  // (verificat cu ?debug_extract la 25.12.2026); selectorul generic ramane rezerva.
  'techcrunch.com': [['.entry-content p'], ['main p']],
  'franceinfo.fr': [['.c-chapo', '.c-body p'], ['article p'], ['main p']],
  'lefigaro.fr': [['.fig-standfirst', '.fig-paragraph'], ['article p'], ['main p']],
  'aljazeera.com': [['.wysiwyg p'], ['main p']],
  // Factual.ro are HTML invalid: <p> in interiorul altor <p class="wp-block-paragraph">.
  // Grup de tip "bloc": textul se aduna O SINGURA DATA din blocul exterior, iar <p>-urile
  // interioare doar marcheaza unde se rupe paragraful (altfel textul se dubla, fiind in
  // doua elemente potrivite in acelasi timp).
  'factual.ro': [{ block: '.wp-block-paragraph', split: '.wp-block-paragraph p' }, ['p']]
};

// Texte fixe ale unui site (descriere, legende foto, subsol) care nu fac parte din articol.
const ARTICLE_JUNK = {
  'factual.ro': [
    'Factual este prima platformă', 'Suntem 100% independenți', 'Dar poți să ne ajuți',
    'Toate drepturile rezervate', '(Foto:'
  ],
  'digi24.ro': ['Editor : '],
  'gsp.ro': [' - Publicat ', 'Cristian Chivu este Antrenorul Anului 2026! Și-a deschis'],
  'biziday.ro': ['Echipa Biziday nu a solicitat', 'pentru susținerea echipei Biziday'],
  'lefigaro.fr': ['Pour sauvegarder un article vous devez', 'sur l’application du Figaro'],
  'franceinfo.fr': ['lecture automatique des aperçus vidéo', 'France Télévisions utilise votre adresse', 'Votre inscription est bien prise en compte',
    // paginile regionale (france3-regions.franceinfo.fr)
    'France3 Régions sur ', 'Vous pouvez désormais afficher en priorité les articles', 'VOTRE AVIS - En vue de',
    'Cliquez sur la vidéo pour la regarder dans son intégralité'],
  'pressone.ro': ['Dacă aceste articole te ajută, cu o sumă mică'],
  'huffingtonpost.fr': ['En vous inscrivant à ce service'],
  'techcrunch.com': ['By submitting your email, you agree']
};
// =====================================================================
// --- Filtru comun pentru toate sursele: bucati care nu fac parte din articol ---
// Trimiteri la alte articole ("CITEȘTE ȘI: ...", "Vezi și", "Read more", "Lire aussi",
// "Lesen Sie auch"), mesaje de cookie-uri / continut blocat ("Setările tale privind
// cookie-urile nu permit afișarea..."), autopromovare scurta (newsletter, Google News,
// aplicatie) si credite foto. Potrivirea se face fara diacritice si fara majuscule, deci
// prinde si "CITESTE SI", "Citeşte şi" (cu sedila) etc. Paragrafele lungi nu se ating:
// toate regulile au si o limita de lungime, ca sa nu scoata text real din articol.
// =====================================================================
function normalizeJunk(str) {
  return str.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2018\u2019\u201c\u201d\u201e\u00ab\u00bb]/g, '"').replace(/\s+/g, ' ').trim();
}
// Eticheta de trimitere la alt articol, la inceputul paragrafului
const RELATED_MARKER_RE = new RegExp('^(?:[>»▶►•*\\-–—]\\s*)?(?:' + [
  'citeste si', 'citeste mai mult', 'citeste mai multe', 'citeste tot', 'citeste aici', 'citeste continuarea',
  'cititi si', 'vezi si', 'vezi aici', 'vezi video', 'vezi galeria', 'vezi galerie', 'vezi foto', 'vezi mai multe',
  'te-ar putea interesa', "s-ar putea sa te intereseze", 'iti recomandam', 'recomandarea editorului', 'recomandari',
  'articol recomandat', 'articole recomandate', 'pe aceeasi tema', 'mai multe pe aceasta tema', 'legaturi utile',
  'read more', 'read also', 'also read', 'related', 'related articles', 'related stories', 'more on this', 'see also',
  'recommended', 'you may also like', 'you might also like',
  'lire aussi', 'a lire aussi', 'lire egalement', 'a lire egalement', 'voir aussi', 'a voir aussi', 'a decouvrir',
  'sur le meme sujet', 'lire la suite',
  'lesen sie auch', 'lesen sie mehr', 'mehr zum thema', 'auch interessant', 'das konnte sie auch interessieren',
  'weiterlesen', 'siehe auch'
].map(x => x.replace(/[-]/g, '\\-')).join('|') + ')\\b(?:\\s*[:–—>»|]|\\s+-(?=\\s|$))?', 'i');
// Cuvinte care pot incepe si o fraza reala ("Recomandări: beți multe lichide...")
const WEAK_MARKER_RE = /^(?:[>»▶►•*\-–—]\s*)?(?:recomandari|recommended|related)\b/;
// Mesaje de cookie-uri / consimtamant / continut incorporat care nu se poate afisa
const CONSENT_WORD_RE = /cookie|consimtamant|consent|consentement|einwilligung|zustimmung/;
// "consimțământ" singur apare si in stiri reale (medicale, juridice): cerem si o referire la continut
const EMBED_WORD_RE = /cookie|continut|content\b|contenu|inhalt/;
const CONSENT_CONTEXT_RE = /nu permit|nu permite|permit afisarea|pentru a (vizualiza|vedea|afisa|putea vedea)|acest continut|continutul (nu|acesta)|accepta|accepti|activeaza|modifica setarile|this content|to view|to see this|enable|allow|ce contenu|pour (afficher|voir|acceder)|autoriser|accepter|dieser inhalt|anzuzeigen|zustimmen|aktivieren/;
// Autopromovare scurta si credite foto
const PROMO_RE = /^(urmareste-ne|urmareste canalul nostru|urmariti-ne|abonati-va|aboneaza-te|descarca aplicatia|instaleaza aplicatia|ne gasesti si pe|intra pe canalul|alatura-te|sign up for|subscribe to|follow us|download our app|get our newsletter|abonnez-vous|recevez (?:tous les jours|chaque)|inscrivez-vous|suivez-nous|telechargez|abonnieren sie|folgen sie uns|melden sie sich)/;
// Paragrafele mai lungi care incep asa sunt autopromovare doar daca pomenesc un canal
const PROMO_TARGET_RE = /newsletter|canal|channel|google|facebook|instagram|whatsapp|telegram|youtube|twitter|tiktok|linkedin|aplicati|\bapp\b|notific|retele|reseaux|social media|our (coverage|updates)|e-?mail|boite mail|inbox/;
const PHOTO_CREDIT_RE = /^(foto|sursa foto|photo|foto credit|credit foto|credit photo|credit|getty images|shutterstock|imagine ilustrativa|imagine cu caracter ilustrativ|sursa imagine|bildquelle)\s*[:(\/]/;
const AD_LABEL_RE = /^(publicitate|advertisement|advertising|publicite|anzeige|werbung|reclama|continutul continua dupa reclama|articolul continua dupa reclama|scroll to continue|la suite apres la publicite)\.?$/;

// Intoarce paragrafele pastrate si pe cele scoase (cu motivul), ca sa le poata arata diagnosticul.
// Eticheta lipita la finalul unui paragraf real ("... a declarat ministrul. CITEȘTE ȘI: Alt titlu"):
// doar cu majuscule (asa o scriu redactiile) si doar dupa sfarsitul unei fraze.
const TRAILING_MARKER_RE = /([.!?…"”])\s+(?:CITE[SȘŞ]TE [SȘŞ]I|CITI[TȚŢ]I [SȘŞ]I|VEZI [SȘŞ]I|VEZI AICI|READ MORE|LIRE AUSSI|LESEN SIE AUCH)\b[\s\S]*$/;
// kinds (optional): tipul fiecarei bucati ('p' | 'h' | 'l' | 'q'); keptKinds il da pe al celor pastrate.
function cleanArticleParagraphs(paragraphs, kinds = []) {
  const kept = [], removed = [], keptKinds = [];
  for (let i = 0; i < paragraphs.length; i++) {
    let p = paragraphs[i];
    const tail = p.match(TRAILING_MARKER_RE);
    if (tail && tail[0].length - 1 < 250 && p.length - tail[0].length > 60) {
      removed.push({ text: tail[0].slice(1).trim(), why: 'trimitere la alt articol (la finalul paragrafului)' });
      p = p.slice(0, tail.index + 1);
    }
    const n = normalizeJunk(p);
    let why = null;
    const marker = n.match(RELATED_MARKER_RE);
    // Eticheta conteaza doar daca e urmata de un separator (":" "»" "|" ...), daca e scrisa cu
    // majuscule ("CITEȘTE ȘI ...") sau daca paragraful e doar eticheta: altfel "Related to this,
    // ..." ar putea fi o fraza reala din articol.
    const markerText = marker ? marker[0] : '';
    const hasSeparator = /[:\-–—>»|]\s*$/.test(markerText);
    const isUpper = marker && p.slice(0, markerText.length).replace(/[^A-Za-zĂÂÎȘŞȚŢăâîșşțţ]/g, '').length > 3
      && p.slice(0, markerText.length) === p.slice(0, markerText.length).toUpperCase();
    if (marker && (hasSeparator || isUpper || n.length === markerText.length)) {
      const rest = n.slice(marker[0].length).trim();
      if (rest.length === 0) {
        // eticheta singura ("CITEȘTE ȘI:"): urmatorul paragraf scurt e titlul trimis
        why = 'trimitere la alt articol';
        const next = paragraphs[i + 1];
        // un titlu nu se termina cu punct; daca se termina, e o propozitie din articol
        if (next && next.length < 220 && !/\.$/.test(next) && (kinds[i + 1] || 'p') !== 'l') { removed.push({ text: p, why }); removed.push({ text: next, why: 'titlul articolului trimis' }); i++; continue; }
      } else if (p.length < 320 && !(WEAK_MARKER_RE.test(n) && /[.;]$/.test(p))) {
        why = 'trimitere la alt articol';
      }
    }
    if (!why && p.length < 450 && CONSENT_WORD_RE.test(n) && EMBED_WORD_RE.test(n) && CONSENT_CONTEXT_RE.test(n)) why = 'mesaj cookie / continut blocat';
    if (!why && p.length < 300 && PROMO_RE.test(n) && (p.length < 60 || PROMO_TARGET_RE.test(n))) why = 'autopromovare';
    if (!why && p.length < 160 && PHOTO_CREDIT_RE.test(n)) why = 'credit foto';
    if (!why && p.length < 80 && AD_LABEL_RE.test(n)) why = 'eticheta de reclama';
    if (why) removed.push({ text: p, why }); else { kept.push(p); keptKinds.push(kinds[i] || 'p'); }
  }
  return { kept, removed, keptKinds };
}

function junkPatternsForUrl(url) {
  const host = new URL(url).hostname.replace('www.', '');
  const match = Object.entries(ARTICLE_JUNK).find(([domain]) => host.endsWith(domain));
  return match ? match[1] : [];
}

// <br> devine spatiu, iar doua <br> la rand (paragraf nou pe multe site-uri) rup paragraful.
const BR_MARK = '\u0001';
class LineBreakMarker {
  constructor(collector) { this.collector = collector; }
  element() { this.collector.current += BR_MARK; }
}
function pushParagraphs(paragraphs, raw) {
  for (const part of raw.split(/\u0001\s*\u0001[\s\u0001]*/)) {
    const text = clean(part.replace(/\u0001/g, ' ')).replace(/\s+/g, ' ').trim();
    if (text && !looksLikeCode(text)) paragraphs.push(text);
  }
}

// Colector pentru grupurile de tip "bloc": un singur buffer de text (fara dubluri),
// golit la marginile blocului si la marginile paragrafelor interioare.
class BlockCollector {
  constructor(paragraphs, skip = { depth: 0 }) {
    this.paragraphs = paragraphs;
    this.current = '';
    this.skip = skip;
  }
  flush() {
    pushParagraphs(this.paragraphs, this.current);
    this.current = '';
  }
  element(el) {
    this.flush();
    el.onEndTag(() => this.flush());
  }
  text(chunk) {
    if (this.skip.depth > 0) return;
    this.current += chunk.text;
  }
}
// Doar marcheaza marginile paragrafelor interioare; NU aduna text (ca sa nu se dubleze).
class BlockSplitter {
  constructor(block) { this.block = block; }
  element(el) {
    this.block.flush();
    el.onEndTag(() => this.block.flush());
  }
}
const DEFAULT_ARTICLE_SELECTORS = [['article p'], ['main p']];

function getSelectorGroupsForUrl(url) {
  const hostname = new URL(url).hostname.replace('www.', '');
  const match = Object.entries(ARTICLE_EXTRACTORS).find(([domain]) => hostname.endsWith(domain));
  return match?.[1] || DEFAULT_ARTICLE_SELECTORS;
}

// Textul din <script>, <style> si <noscript> nu e continut de articol. Un contor comun
// (skip.depth) e crescut cat timp suntem in interiorul unui astfel de element, iar
// colectorii ignora textul in acel interval.
const NON_CONTENT_TAGS = ['script', 'style', 'noscript'];
// Comentariile cititorilor, casetele despre autor si de donatii nu fac parte din articol
const NON_ARTICLE_BOXES = ['#comments', '#respond', '.comment-list', '.comment-respond', '.pp-multiple-authors-boxes-wrapper', '.bdb-donate', '.bdb-home-support'];
function registerSkipTracking(rewriter, skip) {
  for (const tag of [...NON_CONTENT_TAGS, ...NON_ARTICLE_BOXES]) {
    rewriter.on(tag, {
      element(el) {
        skip.depth++;
        el.onEndTag(() => { skip.depth--; });
      }
    });
  }
}

// Intertitlurile, listele si paragrafele se aduna in ordinea din pagina, ca bucati { text, kind }:
//   'p' paragraf, 'h' intertitlu, 'l' element de lista, 'q' paragraf dintr-un element de lista
//   (devine 'l' sau 'p', dupa cum arata lista: vezi shapeBlocks).
// Elementele pot fi imbricate (<li><p>...): textul il primeste doar cel mai din interior.
class BlockBuilder {
  constructor(skip) {
    this.blocks = [];
    this.skip = skip;
    this.open = [];         // elementele deschise, de la exterior la interior
    this.current = '';
    this.outsideLinks = ''; // textul care nu e in <a>
    this.outsideBold = '';  // textul care nu e ingrosat
    this.link = 0;
    this.bold = 0;
    this.side = 0;          // in meniu, bara laterala, subsol, formular: fara intertitluri si liste
  }
  get kind() { return this.open.length ? this.open[this.open.length - 1].kind : null; }
  flush() {
    const raw = this.current, kind = this.kind;
    const onlyLink = this.outsideLinks.replace(/\u0001/g, '').trim() === '';
    const onlyBold = this.outsideBold.replace(/\u0001/g, '').trim() === '';
    this.current = this.outsideLinks = this.outsideBold = '';
    if (!kind || !raw.trim()) return;
    // O bucata scurta formata numai dintr-un link e o trimitere la alt articol
    if (onlyLink && raw.length < 220) return;
    const texts = [];
    pushParagraphs(texts, raw);
    const inList = kind === 'p' && this.open.some(o => o.kind === 'l');
    for (const text of texts) {
      // Multe redactii scriu intertitlul ca paragraf ingrosat
      const boldTitle = kind === 'p' && !inList && onlyBold && texts.length === 1 && isTitleLike(text);
      this.blocks.push({ text, kind: boldTitle ? 'b' : inList ? 'q' : kind });
    }
  }
  start(kind, el) {
    if (kind !== 'p' && this.side > 0) return;
    this.flush();
    // <p> si intertitlurile nu se imbrica: daca precedentul nu a fost inchis in HTML, se incheie acum
    while (this.open.length && this.kind !== 'l') this.open.pop();
    const inList = this.open.some(o => o.kind === 'l');
    if (kind === 'l' || (kind === 'p' && !inList)) this.link = 0; // <li><a><p>: linkul continua in paragraf
    this.bold = 0;
    const frame = { kind, from: this.blocks.length, chars: 0, linked: 0 };
    this.open.push(frame);
    el.onEndTag(() => {
      const at = this.open.indexOf(frame);
      if (at < 0) return;
      this.flush();
      this.open.length = at;
      // Element de lista facut mai ales din linkuri: trimitere la alt articol, eticheta, buton social
      if (kind === 'l' && frame.linked > frame.chars / 2) this.blocks.length = Math.min(this.blocks.length, frame.from);
    });
  }
  add(kind, text) {
    if (this.skip.depth > 0 || this.kind !== kind) return;
    this.current += text;
    const size = text.replace(/\s/g, '').length;
    for (const o of this.open) { o.chars += size; if (this.link) o.linked += size; }
    if (!this.link) this.outsideLinks += text;
    if (!this.bold) this.outsideBold += text;
  }
  // Leaga un tip de element de colector
  handler(kind) {
    return { element: el => this.start(kind, el), text: chunk => this.add(kind, chunk.text) };
  }
  counter(name) {
    return { element: el => { this[name] = 1; try { el.onEndTag(() => { this[name] = 0; }); } catch { this[name] = 0; } } };
  }
  sideHandler() {
    return { element: el => { this.side++; el.onEndTag(() => { this.side--; }); } };
  }
}
// Intertitlu scris ca paragraf ingrosat: scurt, fara punct la final, nu un nume sau o eticheta
function isTitleLike(text) {
  return text.length >= 12 && text.length <= 140 && !/[.,;:]$|^\(/.test(text) && /\s/.test(text);
}
// Titluri de casete care nu tin de articol
const HEADING_JUNK_RE = /^(newsletter|comentari|comments?\b|commentaires|kommentare|distribuie|share\b|partager|teilen|etichete|taguri|tags?\b|topics?\b|despre autor|about the author|autor(ul|i)?$|most (read|popular)|cele mai citite|cele mai noi|ultimele (stiri|articole)|ultima ora|alte (stiri|articole)|articole (similare|recente|asemanatoare|din aceeasi)|stiri (similare|pe aceeasi)|trending|latest\b|more from|more stories|keep reading|a la une|les plus lus|nos derniers|dans la meme|sur le meme|meistgelesen|mehr aus|urmareste|follow|abon|subscribe|sign up|inscri|publicitate|recomand|parteneri|editorii recomanda|get\b.*(newsletter|inbox)|sustine|doneaz|surse?:?$|poate te interes|citeste si|leave a|one comment|related\b|more on this|jetzt artikel|les videos du moment|cet article vous a interesse|\d+ (comment|comentari))/;
// Alege ce intertitluri si liste chiar tin de articol. Regulile sunt prudente: in dubiu,
// intertitlul sau lista se lasa deoparte, iar textul ramane ca inainte.
function shapeBlocks(blocks) {
  const isText = b => b && b.kind === 'p';
  // 1. Listele: cel putin 2 elemente, anuntate de "..:" ori de un intertitlu, sau cu text consistent
  const listed = [];
  for (let i = 0; i < blocks.length;) {
    if (blocks[i].kind !== 'l' && blocks[i].kind !== 'q') { listed.push(blocks[i++]); continue; }
    let j = i;
    while (j < blocks.length && (blocks[j].kind === 'l' || blocks[j].kind === 'q')) j++;
    const run = blocks.slice(i, j), before = listed[listed.length - 1];
    const average = run.reduce((n, b) => n + b.text.length, 0) / run.length;
    const announced = before && (/:$/.test(before.text) || before.kind === 'h' || before.kind === 'b');
    const inArticle = listed.some(isText);
    const junkBox = before && before.kind !== 'p' && HEADING_JUNK_RE.test(normalizeJunk(before.text));
    if (junkBox) { i = j; continue; } // "Citeste si", "Related topics": cutia intreaga nu tine de articol
    const repeated = new Set(run.map(b => b.text)).size < run.length * 0.7; // ex. "j'aime" la fiecare comentariu
    if (run.length >= 2 && inArticle && !repeated && (average >= 45 || (announced && average >= 4))) {
      run.forEach(b => listed.push({ text: b.text, kind: 'l' }));
    } else {
      // nu e o lista a articolului: raman doar paragrafele adevarate din ea, ca pana acum
      run.forEach(b => { if (b.kind === 'q' && !looksLikeJunk(b.text)) listed.push({ text: b.text, kind: 'p' }); });
    }
    i = j;
  }
  // 2. Paragrafele: fragmentele scurte ("Foto", nume, etichete) se scot
  const cleaned = listed.filter(b => b.kind !== 'p' || !looksLikeJunk(b.text));
  // 3. Intertitlurile: in interiorul articolului, urmate de text sau lista, o singura data
  const seen = new Set();
  const out = [];
  cleaned.forEach((b, i) => {
    if (b.kind !== 'h' && b.kind !== 'b') { out.push(b); return; }
    const next = cleaned[i + 1], n = normalizeJunk(b.text);
    const good = b.text.length >= 3 && b.text.length <= 160 && !HEADING_JUNK_RE.test(n) && !seen.has(n)
      && out.some(isText) && next && (isText(next) || next.kind === 'l');
    if (good) { seen.add(n); out.push({ text: b.text, kind: 'h' }); return; }
    // un paragraf ingrosat care nu e intertitlu ramane text obisnuit, daca arata a propozitie
    if (b.kind === 'b' && !looksLikeJunk(b.text)) out.push({ text: b.text, kind: 'p' });
  });
  return out;
}



// --- Limite si timeout-uri (gandite pentru planul gratuit Cloudflare) ---
const SOURCE_TIMEOUT_MS = 10000;  // generos: aplicatia citeste din KV, deci asta afecteaza doar cron-ul din fundal
// Cloudflare permite maximum 6 conexiuni deschise simultan intr-o rulare; cererile in
// plus stau la coada. Le limitam noi la 5, ca timeout-ul sa porneasca abia cand cererea
// chiar incepe (altfel sursele de la coada expirau inainte sa fie macar cerute).
const MAX_PARALLEL_FETCHES = 5;

// Ruleaza fn pe fiecare element, cu cel mult `limit` in paralel. Intoarce rezultate
// in acelasi format ca Promise.allSettled.
async function mapWithConcurrency(list, limit, fn) {
  const results = new Array(list.length);
  let next = 0;
  async function runner() {
    while (next < list.length) {
      const i = next++;
      try {
        results[i] = { status: 'fulfilled', value: await fn(list[i], i) };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, runner));
  return results;
}
const ARTICLE_TIMEOUT_MS = 8000;

// fetch cu timeout: daca sursa nu raspunde in timpul dat, cererea e abandonata.
// Cronometrul NU se opreste cand sosesc antetele: ramane activ si cat se citeste corpul
// raspunsului (.text(), .arrayBuffer()), altfel un site care trimite foarte incet putea
// tine ocupat un loc pana la oprirea fortata a intregii rulari. Dupa ce corpul a fost
// citit, abort() nu mai are niciun efect.
async function fetchWithTimeout(url, options = {}, timeoutMs = SOURCE_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (e) {
    clearTimeout(timer);
    throw e;
  }
}

// Paginile anti-bot sunt mici (cateva KB); verificam dimensiunea ca sa nu confundam
// un articol normal care doar incarca un script reCAPTCHA pentru comentarii.
const GOOD_ARTICLE_CHARS = 500;
const ANTI_BOT_RE = /client challenge|captcha|cf-browser-verification|datadome|just a moment|access denied|are you a robot/i;
function isAntiBotPage(html) {
  return html.length < 20000 && ANTI_BOT_RE.test(html);
}
function looksLikeAntiBot(status, html) {
  return [401, 403, 429].includes(status) || isAntiBotPage(html);
}

// Textul paginii, in codarea ei reala: antetul Content-Type, apoi <meta charset>, altfel UTF-8.
async function readHtml(response) {
  const buffer = await response.arrayBuffer();
  const fromHeader = (response.headers.get('Content-Type') || '').match(/charset=["']?([\w-]+)/i);
  const head = new TextDecoder('latin1').decode(buffer.slice(0, 4096));
  const charset = (fromHeader || head.match(/<meta[^>]*charset=["']?([\w-]+)/i) || [])[1] || 'utf-8';
  try {
    return new TextDecoder(charset).decode(buffer);
  } catch {
    return new TextDecoder().decode(buffer); // nume de codare necunoscut
  }
}

function isRootPath(url) {
  try { return new URL(url).pathname.replace(/\/+$/, '') === ''; } catch { return false; }
}

// Site-uri ale caror articole trebuie cerute cu alta "identitate" decat browserul (vezi HEADER_VARIANTS).
const ARTICLE_HEADERS = {
  'ziarullumina.ro': 'appBot'
};
function articleHeadersFor(url) {
  const host = (hostOf(url) || '').replace(/^www\./, '');
  const match = Object.keys(ARTICLE_HEADERS).find(d => host === d || host.endsWith('.' + d));
  return match ? HEADER_VARIANTS[ARTICLE_HEADERS[match]] : BROWSER_HEADERS;
}

// Raspunsul: text = bucatile despartite de un rand gol; kinds = cate o litera pentru fiecare bucata
// ('p' paragraf, 'h' intertitlu, 'l' element de lista). Aplicatiile vechi folosesc doar text.
// Descarca pagina O SINGURA DATA si incearca pe ea, pe rand, grupurile de selectori.
// Intoarce si motivul, cand nu reuseste: aplicatia il arata utilizatorului.
//   reason: 'ok' | 'blocked' (zid anti-bot) | 'empty' (text negasit, posibil abonament)
//           | 'gone' (articol sters sau mutat) | 'timeout' | 'error'
async function extractArticleDetailed(articleUrl) {
  let response;
  try {
    response = await fetchWithTimeout(articleUrl, { headers: articleHeadersFor(articleUrl) }, ARTICLE_TIMEOUT_MS);
  } catch (e) {
    return { text: '', reason: e && e.name === 'AbortError' ? 'timeout' : 'error' };
  }
  let html;
  try {
    html = await readHtml(response);
  } catch (e) {
    return { text: '', reason: e && e.name === 'AbortError' ? 'timeout' : 'error' };
  }
  if ([401, 403, 429].includes(response.status)) return { text: '', reason: 'blocked' };
  if (response.status === 404 || response.status === 410) return { text: '', reason: 'gone' };
  if (!response.ok) return { text: '', reason: isAntiBotPage(html) ? 'blocked' : 'error' };
  // Articol sters: multe site-uri trimit la prima pagina, al carei text nu e articolul cerut
  if (response.redirected && isRootPath(response.url) && !isRootPath(articleUrl)) return { text: '', reason: 'gone' };

  // Primul grup care da un text consistent castiga; altfel pastram varianta cea mai bogata
  // (inainte castiga primul grup care gasea orice, chiar si doua fraze).
  let best = null, bestSize = 0;
  const junk = junkPatternsForUrl(articleUrl);
  for (const group of getSelectorGroupsForUrl(articleUrl)) {
    const rewriter = new HTMLRewriter();
    const skip = { depth: 0 };
    registerSkipTracking(rewriter, skip);
    let blocks;
    if (Array.isArray(group)) {
      const builder = new BlockBuilder(skip);
      for (const tag of ['nav', 'aside', 'footer', 'form']) rewriter.on(tag, builder.sideHandler());
      for (const selector of group) {
        const box = selector.endsWith(' p') ? selector.slice(0, -1) : null; // ".entry p" -> ".entry "
        const inner = box || `${selector} `;
        rewriter.on(`${inner}a[href]`, builder.counter('link'));
        rewriter.on(`${inner}strong`, builder.counter('bold'));
        rewriter.on(`${inner}b`, builder.counter('bold'));
        if (box) {
          for (const h of ['h2', 'h3', 'h4']) rewriter.on(box + h, builder.handler('h'));
          rewriter.on(`${box}li`, builder.handler('l'));
        }
        rewriter.on(selector, builder.handler(/(^|[\s.])h[2-4]\b/.test(selector) ? 'h' : 'p'));
        rewriter.on(`${inner}br`, new LineBreakMarker(builder));
      }
      await rewriter.transform(new Response(html)).text();
      builder.flush(); // ultima bucata, daca nu a fost inchisa in HTML
      blocks = builder.blocks;
    } else {
      const paragraphs = [];
      const collector = new BlockCollector(paragraphs, skip);
      rewriter.on(group.block, collector);
      rewriter.on(`${group.block} br`, new LineBreakMarker(collector));
      if (group.split) rewriter.on(group.split, new BlockSplitter(collector));
      await rewriter.transform(new Response(html)).text();
      collector.flush();
      blocks = paragraphs.map(text => ({ text, kind: 'p' }));
    }
    if (junk.length) blocks = blocks.filter(b => !junk.some(j => b.text.includes(j)));
    const cleaned = cleanArticleParagraphs(blocks.map(b => b.text), blocks.map(b => b.kind));
    blocks = shapeBlocks(cleaned.kept.map((text, i) => ({ text, kind: cleaned.keptKinds[i] })));
    // Pragul de calitate numara doar paragrafele: un meniu lung nu trece drept articol
    const size = blocks.reduce((n, b) => n + (b.kind === 'p' ? b.text.length : 0), 0);
    const result = { text: blocks.map(b => b.text).join('\n\n'), kinds: blocks.map(b => b.kind).join(''), reason: 'ok' };
    if (size >= GOOD_ARTICLE_CHARS) return result;
    if (size > bestSize) { best = result; bestSize = size; }
  }
  // Abia acum decidem ca e un zid anti-bot: un articol scurt, dar bun, poate avea reCAPTCHA la comentarii
  if (bestSize < GOOD_ARTICLE_CHARS && isAntiBotPage(html)) return { text: '', reason: 'blocked' };
  return best || { text: '', reason: 'empty' };
}

// null = pagina citita, fara poza; undefined = eroare trecatoare (se mai incearca)
async function fetchOgImage(articleUrl) {
  try {
    const response = await fetchWithTimeout(articleUrl, { headers: BROWSER_HEADERS });
    if (response.status >= 500 || response.status === 429) return undefined;
    const html = await response.text();
    const match = html.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*property=["']og:image["']/i);
    return match ? normalizeItem({ title: '', link: articleUrl, image: match[1] }).image : null;
  } catch {
    return undefined;
  }
}

// =====================================================================
// --- Stocarea feed-ului: Workers KV ---
// De ce KV si nu Cache API: pe *.workers.dev, Cache API (caches.default) nu are
// niciun efect - Cloudflare il activeaza doar pe domenii proprii. KV merge si pe
// workers.dev si e inclus in planul gratuit: 100.000 citiri/zi si 1.000 scrieri/zi.
// Scrierile sunt resursa rara, asa ca le facem aproape exclusiv din cron (la 4
// minute = ~360 pe zi). O cerere normala scrie doar daca feed-ul lipseste complet
// sau e foarte vechi (cron oprit), si atunci cel mult o data la 5 minute.
// Daca legatura KV nu e configurata (env.FEED_KV lipseste), Worker-ul functioneaza
// in continuare, doar ca fara stocare (incarcare live la fiecare deschidere).
// =====================================================================
const FEED_KV_KEY = 'feed:v2';
const FEED_FRESH_MS = 15 * 60 * 1000;          // peste 15 min fara actualizare = cron-ul probabil nu ruleaza
const STALE_REFRESH_GAP_MS = 5 * 60 * 1000;    // cel mult o reimprospatare din cereri normale la 5 min
const MAX_ITEMS_PER_SOURCE = 30;               // payload mai mic -> descarcare si afisare mai rapide
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_ITEM_AGE_MS = 7 * DAY_MS;
const MAX_OG_IMAGE_FETCHES = 3;                // plafon fix de subrequests pentru poze (pozele gasite se refolosesc intre rulari)
const OG_IMAGE_SOURCES = ['Digi24'];           // HotNews scos: acolo og:image nu functiona oricum

// Buget subrequests pe o rulare (limita planului gratuit: 50):
// 41 surse + max 3 poze og:image = 44 in cel mai rau caz (mai putin cand sursele rare sunt sarite), marja de siguranta de 6 - nu mai adaugati surse fara sa scoateti altele (operatiile KV au limita lor separata).
// Pozele og:image deja gasite se preiau din feed-ul anterior, deci cele 3 cereri merg doar pe articolele noi.

// Surse ale caror date nu reflecta momentul publicarii online:
// - articol fara data (ex. Historia, daca dispare din pagina) -> "prima data vazut"
// - orice sursa cu data in viitor (tipic Ziarul Lumina, care pune data editiei
//   tiparite) -> folosim tot "prima data vazut"
// "Prima data vazut" se pastreaza de la o rulare la alta in chiar feed-ul salvat
// in KV (campul firstSeen: link -> [prima data, ultima data vazut]), deci nu costa scrieri
// suplimentare. Se retine pentru TOATE articolele din pagina sursei, nu doar pentru cele 30
// afisate: altfel cele ramase pe dinafara erau "redescoperite" la fiecare rulare si apareau
// mereu ca publicate acum. Precizie: ~4 minute (intervalul cron).
const FUTURE_TOLERANCE_MS = 10 * 60 * 1000;
const FIRST_SEEN_KEEP_MS = 14 * 24 * 60 * 60 * 1000; // dupa ce articolul dispare din pagina sursei

// --- Protectie impotriva folosirii Worker-ului ca proxy de catre altii ---
const APP_HOSTS = ['tomitaro25.github.io', 'localhost', '127.0.0.1'];
// Domenii ale articolelor diferite de domeniul feed-ului (ex. HotNews vine prin feedburner).
const EXTRA_ARTICLE_DOMAINS = ['hotnews.ro', 'bbc.com', 'bbc.co.uk', 'franceinfo.fr'];
// Domenii de feed care NU gazduiesc articole (nu le permitem la ?article=).
const FEED_ONLY_DOMAINS = ['feedburner.com'];
const ARTICLE_ALLOWED_DOMAINS = [...new Set([
  ...SOURCES.map(s => new URL(s.url).hostname.toLowerCase().replace(/^(www|feeds|rss)\./, ''))
    .filter(h => !FEED_ONLY_DOMAINS.includes(h)),
  ...EXTRA_ARTICLE_DOMAINS
])];
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function isHttpUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function isAllowedArticleUrl(value) {
  if (!isHttpUrl(value)) return false;
  const host = new URL(value).hostname.toLowerCase();
  return ARTICLE_ALLOWED_DOMAINS.some(d => host === d || host.endsWith('.' + d));
}

function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch { return null; }
}

// Pe langa lista fixa, acceptam si orice domeniu folosit EFECTIV de linkurile surselor
// noastre la ultima actualizare (retinut in feed-ul din KV). Asa, cand o sursa isi muta
// articolele pe alt domeniu (cum a facut France Info: francetvinfo.fr -> franceinfo.fr),
// extragerea continua sa mearga fara interventie. Domeniile complet straine raman blocate.
async function isAllowedArticle(url, env) {
  if (isAllowedArticleUrl(url)) return true;
  const host = hostOf(url);
  if (!host || !isHttpUrl(url) || !env.FEED_KV) return false;
  try {
    const stored = await env.FEED_KV.get(FEED_KV_KEY, 'json');
    if (!stored) return false;
    const hosts = stored.articleHosts || [];
    return hosts.includes(host);
  } catch {
    return false;
  }
}

// Unele browsere/aplicatii nu trimit Referer - pe acelea nu le blocam. Blocam doar
// cererile venite explicit din alte site-uri (cineva care ne-ar folosi proxy-ul).
function refererAllowed(request) {
  const ref = request.headers.get('Referer');
  if (!ref) return true;
  try {
    return APP_HOSTS.includes(new URL(ref).hostname);
  } catch {
    return false;
  }
}

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' };

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...extraHeaders } });
}

async function fetchSourceItems(source) {
  return (await fetchRawItems(source)).filter(it => it && it.title && isHttpUrl(it.link)).map(normalizeItem);
}
async function fetchRawItems(source) {
  if (source.fetchAndParse) return source.fetchAndParse();
  const response = await fetchWithTimeout(source.url, { headers: source.headers || BROWSER_HEADERS });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const text = await response.text();
  if (!text.trim()) throw new Error(`HTTP ${response.status}, raspuns gol (probabil limitare de cereri)`);
  return source.parse(text);
}

function parseTime(dateStr) {
  const t = new Date(dateStr).getTime();
  return isNaN(t) ? null : t;
}

// Construieste feed-ul complet. `previous` = ultimul feed salvat (sau null), folosit
// pentru: (1) "prima data vazut" la datele nesigure, (2) pastrarea temporara a
// articolelor unei surse care a picat la rularea curenta.
async function buildFeed(previous) {
  const now = Date.now();
  const previousBySource = new Map();
  const firstSeen = new Map();
  const previousImage = new Map();
  const previousImageErrors = new Map();
  if (previous && Array.isArray(previous.items)) {
    for (const it of previous.items) {
      if (it.image && it.link) previousImage.set(it.link, it.image);
      else if (it.imageTried && it.link) previousImage.set(it.link, null);
      if (it.imageErrors && it.link) previousImageErrors.set(it.link, it.imageErrors);
      if (!previousBySource.has(it.source)) previousBySource.set(it.source, []);
      previousBySource.get(it.source).push(it);
      const seenAt = it.dateEstimated && parseTime(it.date);
      if (seenAt) firstSeen.set(it.link, [seenAt, now]);
    }
    for (const [link, [first, last]] of Object.entries(previous.firstSeen || {})) {
      if (now - last <= FIRST_SEEN_KEEP_MS) firstSeen.set(link, [first, last]);
    }
  }

  // Articolele pastrate de la o rulare anterioara tot trebuie sa respecte limita de 7 zile.
  const keptFromPrevious = name => (previousBySource.get(name) || []).filter(it => {
    const t = parseTime(it.date);
    return t === null || now - t <= MAX_ITEM_AGE_MS;
  });

  // Surse "rare": daca au fost citite recent si avem articolele lor, nu le cerem acum.
  const lastFetched = (previous && previous.sourceFetchedAt) || {};
  const skipped = SOURCES.map(s => Boolean(
    s.minIntervalMs && lastFetched[s.name] && now - lastFetched[s.name] < s.minIntervalMs
  ));
  const sourceFetchedAt = {};
  const settled = await mapWithConcurrency(SOURCES, MAX_PARALLEL_FETCHES,
    (s, i) => (skipped[i] ? null : fetchSourceItems(s)));

  const failedSources = [];
  const sourceIssues = {}; // motivul exact, afisat in ?debug_feed=1
  let items = [];
  let freshSources = 0; // surse care chiar au raspuns acum

  settled.forEach((result, index) => {
    const source = SOURCES[index];
    if (skipped[index]) {
      sourceFetchedAt[source.name] = lastFetched[source.name];
      const kept = keptFromPrevious(source.name);
      if (kept.length === 0 || ((previous && previous.failedSources) || []).includes(source.name)) {
        // In pauza dupa o incercare esuata: ramane marcata indisponibila, cu motivul de atunci.
        failedSources.push(source.name);
        sourceIssues[source.name] = (previous && previous.sourceIssues && previous.sourceIssues[source.name]) || 'in pauza intre citiri';
      }
      items.push(...kept);
      return;
    }
    // Pentru sursele rare retinem si incercarile esuate, ca sa nu insistam la 4 minute dupa un 429.
    if (source.minIntervalMs) sourceFetchedAt[source.name] = now;
    let sourceItems = result.status === 'fulfilled' && Array.isArray(result.value)
      ? result.value.filter(it => it && it.title && isHttpUrl(it.link))
      : [];

    if (sourceItems.length > 0) freshSources++;
    if (sourceItems.length === 0) {
      failedSources.push(source.name);
      sourceIssues[source.name] = result.status === 'rejected'
        ? String(result.reason && (result.reason.name === 'AbortError' ? `timeout ${SOURCE_TIMEOUT_MS / 1000}s` : result.reason.message || result.reason))
        : 'raspuns fara articole recunoscute';
      // Sursa n-a raspuns acum: pastram ce aveam de la ea, ca sa nu dispara din lista.
      items.push(...keptFromPrevious(source.name));
      return;
    }

    sourceItems = sourceItems.map(it => {
      let t = parseTime(it.date);
      if (source.futureMeansYesterday && t !== null && t > now + FUTURE_TOLERANCE_MS && t - DAY_MS <= now) {
        t -= DAY_MS;
        it = { ...it, date: new Date(t).toISOString() };
      }
      const known = firstSeen.get(it.link);
      const untrustworthy = t === null || t > now + FUTURE_TOLERANCE_MS
        // data era in viitor si intre timp "a sosit" (editia tiparita): articolul nu redevine nou
        || (known && t > known[0] + FUTURE_TOLERANCE_MS);
      if (!untrustworthy) return it; // dateEstimated apare doar cand e true (feed mai mic)
      const first = known ? known[0] : now;
      firstSeen.set(it.link, [first, now]);
      return { ...it, date: new Date(first).toISOString(), dateEstimated: true };
    });

    sourceItems = sourceItems
      .filter(it => {
        const t = parseTime(it.date);
        return t === null || now - t <= MAX_ITEM_AGE_MS;
      })
      .sort((a, b) => (parseTime(b.date) || 0) - (parseTime(a.date) || 0))
      .slice(0, MAX_ITEMS_PER_SOURCE);

    if (sourceItems.length === 0) sourceIssues[source.name] = 'doar articole mai vechi de 7 zile';
    items.push(...sourceItems);
  });

  // Deduplicare dupa link (acelasi articol poate veni de doua ori, ex. din articolele pastrate de la rularea anterioara)
  const seen = new Set();
  items = items.filter(it => (seen.has(it.link) ? false : (seen.add(it.link), true)));

  // Poze lipsa: intai refolosim ce am gasit la rularile anterioare (gratuit),
  // apoi cautam og:image doar pentru articolele noi, cu plafon fix.
  items = items.map(i => {
    if (i.image || !previousImage.has(i.link)) return i;
    const img = previousImage.get(i.link);
    return img ? { ...i, image: img } : { ...i, imageTried: true }; // cautata deja, fara rezultat
  });
  const needsImage = items
    .filter(i => !i.image && !i.imageTried && OG_IMAGE_SOURCES.includes(i.source))
    .slice(0, MAX_OG_IMAGE_FETCHES);
  const fetchedImages = await mapWithConcurrency(needsImage, MAX_PARALLEL_FETCHES, i => fetchOgImage(i.link));
  needsImage.forEach((item, idx) => {
    const found = fetchedImages[idx].value;
    item.image = found || null;
    if (found) { delete item.imageErrors; return; }
    // La o eroare trecatoare mai incercam de doua ori; o pagina fara poza nu se mai cere
    const errors = found === undefined ? (previousImageErrors.get(item.link) || 0) + 1 : 0;
    if (found === null || errors >= 3) item.imageTried = true; else item.imageErrors = errors;
  });

  return {
    // Daca nu a raspuns nicio sursa, lista e cea veche: nu ii dam o ora noua, ca aplicatia sa poata avertiza
    generatedAt: freshSources === 0 && previous && previous.generatedAt ? previous.generatedAt : now,
    articleHosts: [...new Set(items.map(i => hostOf(i.link)).filter(Boolean))],
    items,
    sources: SOURCES.map(s => ({ name: s.name, country: s.country, category: s.category, lang: s.lang || 'ro' })),
    failedSources,
    sourceIssues,
    sourceFetchedAt,
    firstSeen: Object.fromEntries(firstSeen)
  };
}

// Citeste feed-ul anterior, construieste unul nou si il salveaza in KV.
// Nu suprascrie niciodata un feed bun cu unul gol (ex. cand pica toata reteaua).
async function refreshFeed(env) {
  let previous = null;
  if (env.FEED_KV) {
    try {
      previous = await env.FEED_KV.get(FEED_KV_KEY, 'json');
    } catch (e) {
      // Eroare trecatoare la citire (nu "gol"): fara istoric am pierde "prima data vazut" si
      // articolele surselor cazute, deci lasam feed-ul bun neatins pana la rularea urmatoare.
      console.error('Citire KV esuata, sar peste rulare:', e);
      return null;
    }
  }
  const feed = await buildFeed(previous);
  if (env.FEED_KV && feed.items.length > 0) {
    // generatedAt si in metadata: cererea principala afla varsta feed-ului fara sa
    // citeasca si sa reconstruiasca tot JSON-ul (cateva sute de KB) la fiecare deschidere.
    try { await env.FEED_KV.put(FEED_KV_KEY, JSON.stringify(feed), { metadata: { generatedAt: feed.generatedAt } }); }
    catch (e) { console.error('Scriere KV esuata:', e); }
  }
  return feed;
}

function feedResponse(feed, status) {
  return jsonResponse(
    { items: feed.items, sources: feed.sources, failedSources: feed.failedSources || [], generatedAt: feed.generatedAt },
    200,
    { 'Cache-Control': 'no-cache', 'X-Feed-Status': status, 'X-Feed-Age-Seconds': String(Math.round((Date.now() - feed.generatedAt) / 1000)) }
  );
}

let lastRequestTriggeredRefresh = 0;

// =====================================================================
// --- Diagnostic extragere text: ?debug_extract=France%20Info,Le%20Figaro (optional &show=1, &url=<articol>) ---
// Pentru fiecare sursa: ia cel mai recent articol, il descarca O SINGURA DATA si
// verifica (1) daca pagina e un zid anti-bot si (2) cate paragrafe gaseste fiecare
// selector candidat, aplicat pe acelasi HTML (fara cereri suplimentare).
// =====================================================================
const EXTRACT_PROBE_SELECTORS = [
  'article p', 'main p', '[itemprop="articleBody"] p', '.c-body p', '.article-body p', '.article__content p', '.entry-content p', '.content p',
  '.wp-block-paragraph', '.wp-block-paragraph p', '.art-content p', 'p'
];

async function countWithSelector(html, selector) {
  const paragraphs = [];
  const skip = { depth: 0 };
  const rewriter = new HTMLRewriter();
  registerSkipTracking(rewriter, skip);
  const builder = new BlockBuilder(skip);
  await rewriter.on(`${selector} a[href]`, builder.counter('link')).on(selector, builder.handler('p'))
    .on(`${selector} br`, new LineBreakMarker(builder)).transform(new Response(html)).text();
  builder.flush();
  builder.blocks.forEach(b => paragraphs.push(b.text));
  return { selector, paragraphs: paragraphs.length, chars: paragraphs.join(' ').length, _texts: paragraphs };
}

async function latestLinkForSource(source, env) {
  if (env.FEED_KV) {
    try {
      const stored = await env.FEED_KV.get(FEED_KV_KEY, 'json');
      const item = stored && stored.items.find(i => i.source === source.name);
      if (item) return item.link;
    } catch {}
  }
  const items = await fetchSourceItems(source);
  return items[0] && items[0].link;
}

// Elementele HTML (tag#id.clase) deschise inainte de un paragraf: arata in ce container
// sta textul, ca sa alegem selectorul potrivit. Folosit doar de ?debug_extract=...&show=1.
function tagContextBefore(html, text) {
  const clean = text.replace(/…$/, '');
  let idx = html.indexOf(clean.slice(0, 30));
  if (idx < 0) {
    const words = clean.split(/\s+/);
    for (let k = 2; k < Math.min(words.length - 4, 12) && idx < 0; k++) idx = html.indexOf(words.slice(k, k + 4).join(' '));
  }
  if (idx < 0) return null;
  const before = html.slice(Math.max(0, idx - 5000), idx);
  return [...before.matchAll(/<([a-z0-9]+)\b([^>]*)>/gi)].map(m => {
    const cls = (m[2].match(/class=["']([^"']+)["']/i) || [])[1];
    const id = (m[2].match(/\bid=["']([^"']+)["']/i) || [])[1];
    return m[1].toLowerCase() + (id ? '#' + id : '') + (cls ? '.' + cls.trim().split(/\s+/).join('.') : '');
  }).filter(t => !/^(a|span|strong|em|b|i|u|br|img|source|picture|svg|path|use|meta|link|figcaption)\b/.test(t)).slice(-15);
}

async function diagnoseExtraction(name, env, show = false, urlOverride = null) {
  const source = SOURCES.find(s => s.name === name);
  const candidate = !source && CANDIDATE_FEEDS.find(c => c.name === name);
  if (!source && !candidate) return { source: name, error: 'sursa necunoscuta' };
  try {
    let link;
    if (urlOverride) {
      if (!(await isAllowedArticle(urlOverride, env))) return { source: name, error: 'adresa nu apartine unei surse' };
      link = urlOverride;
    } else if (source) {
      link = await latestLinkForSource(source, env);
    } else {
      const r0 = await fetchWithTimeout(candidate.urls[0], { headers: BROWSER_HEADERS });
      const items = parseAnyFeed(await r0.text());
      link = items[0] && items[0].link;
    }
    if (!link) return { source: name, error: 'niciun articol in feed' };
    const r = await fetchWithTimeout(link, { headers: articleHeadersFor(link) }, ARTICLE_TIMEOUT_MS);
    const html = await readHtml(r);
    const blocked = looksLikeAntiBot(r.status, html);
    const bySelector = [];
    for (const sel of EXTRACT_PROBE_SELECTORS) bySelector.push(await countWithSelector(html, sel));
    const working = bySelector.filter(x => x.chars >= 800).map(x => x.selector);
    // &show=1: ce text ar lua selectorul curent si ce paragrafe raman pe dinafara (fata de toate <p>)
    let preview;
    if (show) {
      const firstGroup = getSelectorGroupsForUrl(link)[0];
      const currentSel = Array.isArray(firstGroup) ? firstGroup[0] : 'p';
      const cur = bySelector.find(x => x.selector === currentSel) || await countWithSelector(html, currentSel);
      const all = bySelector.find(x => x.selector === 'p');
      const inCurrent = new Set(cur._texts);
      const cut = t => (t.length > 220 ? t.slice(0, 220) + '…' : t);
      const cleaned = cleanArticleParagraphs(cur._texts);
      preview = {
        removedByFilter: [...cleaned.removed, ...cleaned.kept.filter(looksLikeJunk).map(text => ({ text, why: 'fragment scurt' }))]
          .map(r => ({ why: r.why, text: cut(r.text) })),
        currentSelector: currentSel,
        taken: cur._texts.map(cut),
        leftOut: (all ? all._texts : []).filter(t => !inCurrent.has(t)).map(cut)
      };
      const leftOutFull = (all ? all._texts : []).filter(t => !inCurrent.has(t));
      if (leftOutFull.length) preview.containerOfFirstLeftOut = tagContextBefore(html, leftOutFull[0]);
      if (cur._texts.length) preview.containerOfFirstTaken = tagContextBefore(html, cur._texts[0]);
    }
    bySelector.forEach(x => delete x._texts);
    return {
      source: name,
      link,
      status: r.status,
      htmlLength: html.length,
      antiBotPage: blocked,
      currentSelectors: getSelectorGroupsForUrl(link),
      selectorsThatWork: working,
      details: bySelector.filter(x => x.paragraphs > 0),
      ...(preview ? { preview } : {})
    };
  } catch (e) {
    return { source: name, error: e && e.name === 'AbortError' ? 'timeout' : String(e && e.message || e) };
  }
}

// =====================================================================
// --- Tester de surse-candidat (doar depanare, nu intra in feed) ---
// ?test_candidates=1          -> le testeaza pe toate
// ?test_candidate=<Nume>      -> testeaza una singura
// Pentru fiecare adresa: raspunde? ce format? cate articole? cat de proaspat e
// cel mai nou? are poze? Nu atinge feed-ul principal si nici KV-ul.
// =====================================================================
// Surse scoase definitiv (articolele blocheaza Worker-ul), pastrate doar ca nota, ca sa nu
// mai fie reincercate: France 24, TV5Monde (403), Le Monde (Client Challenge + abonament),
// RFI FR si RFI România (403 pe tot rfi.fr, 24.10.2026), România Liberă (verificare Cloudflare
// la articole, 24.12.2026).
const CANDIDATE_FEEDS = [
  // Rezerve verificate la 23.09.2026 (feed functional; starea textului complet in comentariu):
  { name: 'The Conversation FR', urls: ['https://theconversation.com/fr/articles.atom'] }, // de retestat: articolul verificat avea doar ~900 de caractere
  { name: 'Economica.net', urls: ['https://www.economica.net/rss'] },                      // text neextras
  { name: 'B365', urls: ['https://b365.ro/feed/'] },                                       // publica rar
  // Rezerve verificate la 11.10.2026 (feed RSS valid, acces liber):
  { name: 'Public Record', urls: ['https://publicrecord.ro/feed/'] },                      // investigativ/dezinformare, se suprapune cu Veridica
  { name: 'Politico Europe', urls: ['https://www.politico.eu/feed/'] }                     // posibil blocaj anti-bot, netestat din Worker
];

async function probeUrl(url) {
  try {
    const r = await fetchWithTimeout(url, { headers: BROWSER_HEADERS });
    if (!r.ok) return { url, verdict: `EROARE HTTP ${r.status}` };
    const text = await r.text();
    const items = parseAnyFeed(text);
    if (items.length === 0) {
      const looksHtml = /<html[\s>]/i.test(text.slice(0, 2000));
      return { url, verdict: looksHtml ? 'PAGINA HTML, NU FEED' : 'FEED FARA ARTICOLE' };
    }
    const times = items.map(i => parseTime(i.date)).filter(t => t !== null);
    const newest = times.length ? Math.max(...times) : null;
    const ageHours = newest === null ? null : Math.round((Date.now() - newest) / 3600000);
    let verdict = 'OK';
    if (newest === null) verdict = 'OK, DAR FARA DATE';
    else if (ageHours > 72) verdict = `VECHI (cel mai nou: acum ${Math.round(ageHours / 24)} zile)`;

    // Incercam si textul complet al primului articol: un numar mic de caractere
    // inseamna paywall sau o structura pe care selectorii generici nu o prind.
    let extracted = { text: '', reason: 'error' };
    try { extracted = await extractArticleDetailed(items[0].link); } catch {}
    const chars = extracted.text.length;
    const articleVerdict =
      extracted.reason === 'blocked' ? 'BLOCAT ANTI-BOT (doar titluri)'
      : extracted.reason === 'timeout' ? 'TIMEOUT LA ARTICOL'
      : chars >= 1500 ? 'TEXT COMPLET'
      : chars >= 300 ? 'TEXT PARTIAL (paywall sau selector de reglat)'
      : 'TEXT NEEXTRAS (selector de reglat)';

    return {
      url,
      verdict,
      articles: items.length,
      newestAgeHours: ageHours,
      withImages: items.filter(i => i.image).length,
      articleText: `${articleVerdict} (${chars} caractere)`,
      sampleTitle: items[0].title.slice(0, 90)
    };
  } catch (e) {
    return { url, verdict: e && e.name === 'AbortError' ? 'TIMEOUT' : `EROARE: ${String(e && e.message || e).slice(0, 80)}` };
  }
}

async function probeCandidate(candidate) {
  const attempts = [];
  for (const url of candidate.urls) {
    const res = await probeUrl(url);
    attempts.push(res);
    if (res.verdict.startsWith('OK')) break; // prima adresa buna e suficienta
  }
  const best = attempts.find(a => a.verdict.startsWith('OK')) || attempts[attempts.length - 1];
  return { name: candidate.name, ...best, triedUrls: attempts.length };
}

const DEBUG_PARAMS = ['debug', 'debug_source', 'debug_parsed', 'debug_feed', 'debug_extract', 'debug_headers', 'test_candidates', 'test_candidate'];
function isMainFeedRequest(requestUrl) {
  const p = requestUrl.searchParams;
  return !p.get('article') && !p.get('image') && !DEBUG_PARAMS.some(name => p.get(name));
}
// Diagnosticul consuma cereri si arata detalii interne: doar proprietarul il poate folosi.
// Fara secretul DEBUG_KEY setat in Cloudflare, e oprit complet.
function debugAllowed(requestUrl, env) {
  const key = String(env.DEBUG_KEY || '').trim(), given = requestUrl.searchParams.get('key') || '';
  if (!key || given.length !== key.length) return false;
  let diff = 0;
  for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

// --- Orchestratorul principal ---
export default {
  async fetch(request, env, ctx) {
    const requestUrl = new URL(request.url);
    const articleParam = requestUrl.searchParams.get('article');
    // Robotii care cauta /favicon.ico, /wp-login.php etc. nu primesc toata lista
    if (requestUrl.pathname !== '/') return new Response('', { status: 404 });
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('', { status: 405 });

    // --- Feed-ul principal (lista de stiri) ---
    if (isMainFeedRequest(requestUrl)) {
      if (!env.FEED_KV) {
        return feedResponse(await buildFeed(null), 'LIVE-NO-KV');
      }
      const maybeRefresh = age => {
        if (age > FEED_FRESH_MS && Date.now() - lastRequestTriggeredRefresh > STALE_REFRESH_GAP_MS) {
          lastRequestTriggeredRefresh = Date.now();
          ctx.waitUntil(refreshFeed(env)); // raspundem imediat, reimprospatam in fundal
        }
      };
      // Calea rapida: feed-ul salvat se trimite ca atare (flux), fara JSON.parse/stringify.
      // Contine si cateva campuri interne mici (articleHosts, sourceIssues...), ignorate de aplicatie.
      try {
        const { value, metadata } = await env.FEED_KV.getWithMetadata(FEED_KV_KEY, 'stream');
        if (value && metadata && metadata.generatedAt) {
          const age = Date.now() - metadata.generatedAt;
          maybeRefresh(age);
          // Lista neschimbata de la ultima descarcare: raspuns gol (304), nu ~350 KB din nou
          const etag = `W/"${metadata.generatedAt}"`;
          if ((request.headers.get('If-None-Match') || '').includes(etag)) {
            await value.cancel();
            return new Response(null, { status: 304, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache', ETag: etag } });
          }
          return new Response(value, { headers: { ...JSON_HEADERS, 'Cache-Control': 'no-cache', ETag: etag,
            'X-Feed-Status': age > FEED_FRESH_MS ? 'STALE' : 'KV', 'X-Feed-Age-Seconds': String(Math.round(age / 1000)) } });
        }
        if (value) await value.cancel(); // feed salvat de o versiune veche, fara metadata -> calea de mai jos
      } catch {}

      let stored = null;
      try { stored = await env.FEED_KV.get(FEED_KV_KEY, 'json'); } catch {}
      if (stored && Array.isArray(stored.items) && stored.items.length > 0) {
        const age = Date.now() - stored.generatedAt;
        maybeRefresh(age);
        return feedResponse(stored, age > FEED_FRESH_MS ? 'STALE' : 'KV');
      }

      // Prima rulare dupa configurare (KV inca gol): construim live si salvam.
      return feedResponse((await refreshFeed(env)) || (await buildFeed(null)), 'FIRST');
    }

    // --- Paginile de diagnostic cer cheia: &key=<valoarea secretului DEBUG_KEY> ---
    if (DEBUG_PARAMS.some(name => requestUrl.searchParams.get(name)) && !debugAllowed(requestUrl, env)) {
      return jsonResponse({
        error: env.DEBUG_KEY ? 'cheie lipsa sau gresita: adauga &key=... la adresa'
          : 'diagnosticul e oprit: adauga secretul DEBUG_KEY in Cloudflare (Settings > Variables and Secrets)'
      }, 403);
    }

    // --- Diagnostic extragere text ---
    const extractParam = requestUrl.searchParams.get('debug_extract');
    if (extractParam) {
      // cel mult 2 surse odata: fiecare inseamna ~12 treceri prin HTML, iar cererile au o limita de CPU
      const names = extractParam.split(',').map(x => x.trim()).filter(Boolean).slice(0, 2);
      const results = [];
      const show = Boolean(requestUrl.searchParams.get('show'));
      const urlOverride = requestUrl.searchParams.get('url');
      for (const n of names) results.push(await diagnoseExtraction(n, env, show, urlOverride));
      return jsonResponse(results);
    }

    // --- Tester surse-candidat ---
    if (requestUrl.searchParams.get('test_candidates')) {
      const results = await mapWithConcurrency(CANDIDATE_FEEDS, MAX_PARALLEL_FETCHES, probeCandidate);
      return jsonResponse(results.map(r => r.value || { error: String(r.reason) }));
    }
    const singleCandidate = requestUrl.searchParams.get('test_candidate');
    if (singleCandidate) {
      const c = CANDIDATE_FEEDS.find(x => x.name === singleCandidate);
      if (!c) return jsonResponse({ error: 'candidat necunoscut', disponibili: CANDIDATE_FEEDS.map(x => x.name) });
      return jsonResponse(await probeCandidate(c));
    }

    // --- Test de "identitate": ?debug_headers=<Sursa>[&url=<adresa articol>] ---
    // Cere feed-ul (sau adresa data) cu fiecare varianta din HEADER_VARIANTS si arata ce
    // raspunde site-ul. Costa 5 cereri, doar cand il rulezi tu.
    const debugHeadersName = requestUrl.searchParams.get('debug_headers');
    if (debugHeadersName) {
      const source = SOURCES.find(s => s.name === debugHeadersName) || CANDIDATE_FEEDS.find(c => c.name === debugHeadersName);
      const custom = requestUrl.searchParams.get('url');
      const target = custom || (source && (source.url || (source.urls && source.urls[0])));
      if (!target || !isHttpUrl(target)) return jsonResponse({ error: 'sursa necunoscuta', disponibile: SOURCES.map(s => s.name) });
      if (custom && !(await isAllowedArticle(custom, env))) return jsonResponse({ error: 'adresa nu apartine unei surse' }, 403);
      const WAF_HEADERS = ['server', 'content-type', 'x-amzn-waf-action', 'cf-mitigated', 'x-sucuri-id', 'x-sucuri-block', 'x-cache', 'via', 'retry-after'];
      const results = await mapWithConcurrency(Object.entries(HEADER_VARIANTS), MAX_PARALLEL_FETCHES, async ([variant, headers]) => {
        try {
          const r = await fetchWithTimeout(target, { headers, redirect: 'follow' });
          const body = await r.text();
          const h = {};
          WAF_HEADERS.forEach(k => { const v = r.headers.get(k); if (v) h[k] = v; });
          return { variant, status: r.status, length: body.length, looksLikeFeed: /<(rss|feed|rdf:RDF)\b/i.test(body), headers: h, start: body.slice(0, 160) };
        } catch (e) {
          return { variant, error: String(e && (e.name === 'AbortError' ? 'timeout' : e.message || e)) };
        }
      });
      return jsonResponse({ target, results: results.map(x => x.value || { error: String(x.reason) }) });
    }

    // --- Stare feed, pentru verificare: ?debug_feed=1 ---
    if (requestUrl.searchParams.get('debug_feed')) {
      if (!env.FEED_KV) return jsonResponse({ storage: 'fara KV (legatura FEED_KV neconfigurata)' });
      const stored = await env.FEED_KV.get(FEED_KV_KEY, 'json');
      if (!stored) return jsonResponse({ storage: 'KV', status: 'gol - inca nicio rulare reusita' });
      const perSource = {};
      stored.items.forEach(i => { perSource[i.source] = (perSource[i.source] || 0) + 1; });
      return jsonResponse({
        storage: 'KV',
        generatedAt: new Date(stored.generatedAt).toISOString(),
        ageMinutes: Math.round((Date.now() - stored.generatedAt) / 60000),
        totalItems: stored.items.length,
        failedSources: stored.failedSources,
        sourceIssues: stored.sourceIssues || {},
        // surse citite mai rar: cu cate minute in urma au fost citite ultima data
        throttledLastFetchMinutes: Object.fromEntries(Object.entries(stored.sourceFetchedAt || {})
          .map(([n, t]) => [n, Math.round((Date.now() - t) / 60000)])),
        perSource
      });
    }

    // --- Proxy de imagini (anti-hotlinking), doar pentru aplicatia noastra ---
    const imageParam = requestUrl.searchParams.get('image');
    if (imageParam) {
      // Fara Referer, acceptam doar cereri facute de un <img> (browserele trimit
      // Sec-Fetch-Dest: image); scripturile straine (curl etc.) nu mai pot folosi proxy-ul.
      const noReferer = !request.headers.get('Referer');
      if (!refererAllowed(request) || !isHttpUrl(imageParam)
        || (noReferer && request.headers.get('Sec-Fetch-Dest') !== 'image')) {
        return new Response('', { status: 403 });
      }
      try {
        const origin = new URL(imageParam).origin;
        const imgResponse = await fetchWithTimeout(imageParam, { headers: { ...articleHeadersFor(imageParam), 'Referer': origin + '/' } });
        if (!imgResponse.ok) return new Response('', { status: 404 });
        const type = imgResponse.headers.get('Content-Type') || '';
        const size = Number(imgResponse.headers.get('Content-Length') || 0);
        if (!type.startsWith('image/')) return new Response('', { status: 415 });
        if (size > MAX_IMAGE_BYTES) return new Response('', { status: 413 });
        // Si fara Content-Length: numaram octetii pe masura ce trec si oprim peste plafon.
        let seen = 0;
        const limiter = new TransformStream({
          transform(chunk, ctrl) {
            seen += chunk.byteLength;
            if (seen > MAX_IMAGE_BYTES) ctrl.error(new Error('imagine prea mare'));
            else ctrl.enqueue(chunk);
          }
        });
        return new Response(imgResponse.body.pipeThrough(limiter), {
          headers: {
            'Content-Type': type,
            'Access-Control-Allow-Origin': '*',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", // un SVG nu poate rula cod
            'Cache-Control': 'public, max-age=86400'
          }
        });
      } catch {
        return new Response('', { status: 502 });
      }
    }

    // --- Depanare: ce extrage parserul nostru dintr-o sursa ---
    const debugParsedName = requestUrl.searchParams.get('debug_parsed');
    if (debugParsedName) {
      const source = SOURCES.find(s => s.name === debugParsedName);
      if (!source) return jsonResponse({ error: `Sursa "${debugParsedName}" nu exista` });
      try {
        const parsedItems = (await fetchSourceItems(source)).slice(0, 5);
        return jsonResponse({ parsedItems });
      } catch (e) {
        return jsonResponse({ error: String(e) });
      }
    }

    // --- Depanare: XML/HTML brut primit de la o sursa ---
    const debugSourceName = requestUrl.searchParams.get('debug_source');
    if (debugSourceName) {
      const source = SOURCES.find(s => s.name === debugSourceName);
      if (!source) return jsonResponse({ error: `Sursa "${debugSourceName}" nu exista` });
      try {
        let status = 200;
        let text;
        if (source.fetchRaw) {
          text = await source.fetchRaw();
        } else {
          const r = await fetchWithTimeout(source.url, { headers: source.headers || BROWSER_HEADERS });
          status = r.status;
          text = await r.text();
        }
        return jsonResponse({ status, length: text.length, snippet: text.slice(0, 4000) });
      } catch (e) {
        return jsonResponse({ error: String(e) });
      }
    }

    // --- Textul complet al unui articol (doar de pe domeniile surselor noastre) ---
    if (articleParam) {
      if (!refererAllowed(request) || !(await isAllowedArticle(articleParam, env))) {
        return jsonResponse({ text: '', error: 'domeniu nepermis' }, 403);
      }
      try {
        if (requestUrl.searchParams.get('debug')) {
          const response = await fetchWithTimeout(articleParam, { headers: articleHeadersFor(articleParam) }, ARTICLE_TIMEOUT_MS);
          const html = await response.text();
          return jsonResponse({ status: response.status, length: html.length, snippet: html.slice(0, 3000) });
        }
        return jsonResponse(await extractArticleDetailed(articleParam));
      } catch {
        return jsonResponse({ text: '' }, 502);
      }
    }

    return jsonResponse({ error: 'cerere necunoscuta' }, 400);
  },

  // Rulat automat de Cloudflare (Settings > Trigger events > Cron triggers, la 4 minute).
  async scheduled(event, env, ctx) {
    ctx.waitUntil(refreshFeed(env));
  }
};