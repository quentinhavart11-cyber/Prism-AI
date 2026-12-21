/*
 * Prism AI — générateur d'exposés et de PowerPoint natif (sans dépendance).
 * Expose PrismSlides :
 *   parseDeck(raw)          -> { title, slides: [{ title, bullets, notes }] } ou null
 *   buildPptx(deck)         -> Uint8Array (.pptx valide, OOXML + PrismZip)
 *   buildHtmlDeck(deck)     -> string (diaporama HTML autonome, tactile + clavier)
 *   deckToMarkdown(deck)    -> string
 *   isValidDeck(deck)       -> bool
 */
(function (global) {
  'use strict';

  var XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n';
  var SLIDE_W = 12192000;
  var SLIDE_H = 6858000;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }

  function stripFences(s) {
    return String(s || '').replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
  }

  function cleanSlides(arr) {
    var out = [];
    if (!Array.isArray(arr)) return out;
    for (var i = 0; i < arr.length; i++) {
      var s = arr[i];
      if (!s || typeof s !== 'object') continue;
      var title = String(s.title || s.titre || '').trim();
      var rawBullets = s.bullets || s.points || s.contenu || [];
      var bullets = [];
      if (Array.isArray(rawBullets)) {
        for (var b = 0; b < rawBullets.length; b++) {
          var line = String(rawBullets[b] || '').trim();
          if (line) bullets.push(line);
        }
      } else if (rawBullets) {
        bullets.push(String(rawBullets).trim());
      }
      var notes = String(s.notes || s.note || s.script || '').trim();
      var icon = String(s.icon || s.icone || s.picto || '').trim();
      if (icon.length > 4) icon = icon.slice(0, 4);
      if (title || bullets.length) out.push({ title: title, bullets: bullets, notes: notes, icon: icon });
    }
    return out;
  }

  function parseDeck(raw) {
    var text = String(raw || '').trim();
    var deck = null;
    var start = text.indexOf('{');
    var end = text.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        var obj = JSON.parse(stripFences(text.slice(start, end + 1)));
        var slides = cleanSlides(obj.slides || obj.diapositives || obj.diapos || []);
        if (slides.length) {
          deck = { title: String(obj.title || obj.titre || '').trim() || 'Exposé', slides: slides };
        }
      } catch (eJson) { deck = null; }
    }
    if (!deck) deck = parseMarkdownDeck(text);
    return (deck && deck.slides.length) ? deck : null;
  }

  function parseMarkdownDeck(text) {
    var lines = String(text || '').split(/\r?\n/);
    var title = '';
    var slides = [];
    var cur = null;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line || /^```/.test(line)) continue;
      var h1 = line.match(/^#\s+(.+)$/);
      var h2 = line.match(/^#{2}\s+(.+)$/);
      var h3 = line.match(/^#{3}\s+(.+)$/);
      var bullet = line.match(/^[-*•]\s+(.+)$/);
      if (h1 && !cur && !title) { title = h1[1].trim(); continue; }
      if (h2 || h3) {
        if (cur && (cur.title || cur.bullets.length)) slides.push(cur);
        cur = { title: (h2 || h3)[1].trim(), bullets: [], notes: '' };
      } else if (bullet && cur) {
        cur.bullets.push(bullet[1].trim());
      } else if (cur && cur.bullets.length) {
        cur.notes += (cur.notes ? ' ' : '') + line;
      } else if (!cur && !title) {
        title = line.replace(/^#+\s*/, '').trim();
      }
    }
    if (cur && (cur.title || cur.bullets.length)) slides.push(cur);
    if (!slides.length) return null;
    return { title: title || 'Exposé', slides: slides };
  }

  function normalizeDeck(deck) {
    if (!deck || !Array.isArray(deck.slides)) return null;
    var slides = cleanSlides(deck.slides);
    if (!slides.length) return null;
    return { title: String(deck.title || deck.titre || 'Exposé'), slides: slides };
  }

  function isValidDeck(deck) {
    if (!deck || !Array.isArray(deck.slides) || !deck.slides.length) return false;
    for (var i = 0; i < deck.slides.length; i++) {
      var slide = deck.slides[i];
      if (!slide || typeof slide !== 'object' || !Array.isArray(slide.bullets)) return false;
      if (!String(slide.title || slide.titre || '').trim() && !slide.bullets.length) return false;
    }
    return true;
  }

  /* ---------- OOXML : les pièces du .pptx ---------- */

  function contentTypesXml(n) {
    var overrides = '';
    for (var ns = 1; ns <= n; ns++) {
      overrides += '<Override PartName="/ppt/notesSlides/notesSlide' + ns + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>';
    }
    overrides += '<Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/>';
    for (var i = 1; i <= n; i++) {
      overrides += '<Override PartName="/ppt/slides/slide' + i + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>';
    }
    return XML_DECL +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
      '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>' +
      '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>' +
      '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
      overrides +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
      '</Types>';
  }

  function relsRoot() {
    return XML_DECL +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
      '</Relationships>';
  }

  function presentationXml(n) {
    var sldIds = '';
    for (var i = 1; i <= n; i++) {
      sldIds += '<p:sldId id="' + (255 + i) + '" r:id="rId' + (i + 1) + '"/>';
    }
    return XML_DECL +
      '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1">' +
      '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
      '<p:notesMasterIdLst><p:notesMasterId r:id="rId' + (n + 3) + '"/></p:notesMasterIdLst>' +
      '<p:sldIdLst>' + sldIds + '</p:sldIdLst>' +
      '<p:sldSz cx="' + SLIDE_W + '" cy="' + SLIDE_H + '"/>' +
      '<p:notesSz cx="6858000" cy="9144000"/>' +
      '</p:presentation>';
  }

  function presentationRels(n) {
    var rels = '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>';
    for (var i = 1; i <= n; i++) {
      rels += '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide' + i + '.xml"/>';
    }
    rels += '<Relationship Id="rId' + (n + 2) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>';
    rels += '<Relationship Id="rId' + (n + 3) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="notesMasters/notesMaster1.xml"/>';
    return XML_DECL +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + rels + '</Relationships>';
  }

  function theme1Xml() {
    return XML_DECL +
      '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Prism">' +
      '<a:themeElements>' +
      '<a:clrScheme name="Prism"><a:dk1><a:srgbClr val="1C2430"/></a:dk1><a:lt1><a:srgbClr val="FDFCF9"/></a:lt1><a:dk2><a:srgbClr val="3D4A5C"/></a:dk2><a:lt2><a:srgbClr val="EFEDE6"/></a:lt2><a:accent1><a:srgbClr val="1F4E79"/></a:accent1><a:accent2><a:srgbClr val="2E6DA4"/></a:accent2><a:accent3><a:srgbClr val="64748B"/></a:accent3><a:accent4><a:srgbClr val="94A3B8"/></a:accent4><a:accent5><a:srgbClr val="475569"/></a:accent5><a:accent6><a:srgbClr val="B45309"/></a:accent6><a:hlink><a:srgbClr val="1F4E79"/></a:hlink><a:folHlink><a:srgbClr val="64748B"/></a:folHlink></a:clrScheme>' +
      '<a:fontScheme name="Prism"><a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>' +
      '<a:fmtScheme name="Prism">' +
      '<a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>' +
      '<a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>' +
      '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
      '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>' +
      '</a:fmtScheme>' +
      '</a:themeElements>' +
      '<a:objectDefaults/><a:extraClrSchemeLst/>' +
      '</a:theme>';
  }

  function slideMaster1Xml() {
    return XML_DECL +
      '<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>' +
      '<p:spTree>' +
      '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
      '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
      '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Titre"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>' +
      '<p:spPr><a:xfrm><a:off x="838200" y="365125"/><a:ext cx="10515600" cy="1325563"/></a:xfrm></p:spPr>' +
      '<p:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/>' +
      '<a:p><a:pPr algn="ctr"/><a:endParaRPr lang="fr-FR"/></a:p></p:txBody></p:sp>' +
      '<p:sp><p:nvSpPr><p:cNvPr id="3" name="Texte"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>' +
      '<p:spPr><a:xfrm><a:off x="838200" y="1825625"/><a:ext cx="10515600" cy="4351338"/></a:xfrm></p:spPr>' +
      '<p:txBody><a:bodyPr/><a:lstStyle/>' +
      '<a:p><a:endParaRPr lang="fr-FR"/></a:p></p:txBody></p:sp>' +
      '</p:spTree></p:cSld>' +
      '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
      '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>' +
      '<p:txStyles>' +
      '<p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="4000" b="1"><a:solidFill><a:schemeClr val="dk1"/></a:solidFill><a:latin typeface="Calibri Light"/></a:defRPr></a:lvl1pPr></p:titleStyle>' +
      '<p:bodyStyle><a:lvl1pPr marL="342900" indent="-342900"><a:buClr><a:schemeClr val="accent1"/></a:buClr><a:buFont typeface="Arial"/><a:buChar char="\u2022"/><a:defRPr sz="2000"><a:solidFill><a:schemeClr val="dk1"/></a:solidFill></a:defRPr></a:lvl1pPr><a:lvl2pPr marL="742950" indent="-285750"><a:buChar char="\u2013"/><a:defRPr sz="1800"/></a:lvl2pPr><a:lvl3pPr marL="1143000" indent="-228600"><a:buChar char="\u25AA"/><a:defRPr sz="1600"/></a:lvl3pPr><a:lvl4pPr marL="1514475" indent="-228600"><a:buChar char="\u25CF"/><a:defRPr sz="1600"/></a:lvl4pPr><a:lvl5pPr marL="1857375" indent="-228600"><a:buChar char="\u25AB"/><a:defRPr sz="1600"/></a:lvl5pPr><a:lvl6pPr marL="2200375" indent="-228600"><a:buChar char="\u00AB"/><a:defRPr sz="1600"/></a:lvl6pPr><a:lvl7pPr marL="2543375" indent="-228600"><a:buChar char="\u00BB"/><a:defRPr sz="1600"/></a:lvl7pPr><a:lvl8pPr marL="2886375" indent="-228600"><a:buChar char="\u2013"/><a:defRPr sz="1600"/></a:lvl8pPr><a:lvl9pPr marL="3229375" indent="-228600"><a:buChar char="\u2022"/><a:defRPr sz="1600"/></a:lvl9pPr></p:bodyStyle>' +
      '<p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle>' +
      '</p:txStyles>' +
      '</p:sldMaster>';
  }

  function slideMasterRels() {
    return XML_DECL +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>' +
      '</Relationships>';
  }

  function slideLayout1Xml() {
    return XML_DECL +
      '<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="obj" preserve="1">' +
      '<p:cSld name="Diapositive de contenu"><p:spTree>' +
      '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
      '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
      '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Titre"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>' +
      '<p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="fr-FR"/></a:p></p:txBody></p:sp>' +
      '<p:sp><p:nvSpPr><p:cNvPr id="3" name="Texte"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>' +
      '<p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="fr-FR"/></a:p></p:txBody></p:sp>' +
      '</p:spTree></p:cSld>' +
      '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>' +
      '</p:sldLayout>';
  }

  function slideLayoutRels() {
    return XML_DECL +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>' +
      '</Relationships>';
  }

  function bulletsToXml(bullets) {
    var out = '';
    if (!bullets.length) {
      out = '<a:p><a:endParaRPr lang="fr-FR"/></a:p>';
      return out;
    }
    for (var i = 0; i < bullets.length; i++) {
      out += '<a:p><a:r><a:rPr lang="fr-FR" dirty="0"/><a:t>' + esc(bullets[i]) + '</a:t></a:r></a:p>';
    }
    return out;
  }

  function slideXml(deck, i) {
    var s = deck.slides[i];
    return XML_DECL +
      '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:cSld><p:spTree>' +
      '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
      '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
      '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Titre ' + (i + 1) + '"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>' +
      '<p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="fr-FR" dirty="0"/><a:t>' + esc((s.icon ? s.icon + '  ' : '') + (s.title || (i === 0 ? deck.title : 'Diapositive ' + (i + 1)))) + '</a:t></a:r></a:p></p:txBody></p:sp>' +
      '<p:sp><p:nvSpPr><p:cNvPr id="3" name="Texte ' + (i + 1) + '"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>' +
      '<p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>' + bulletsToXml(s.bullets) + '</p:txBody></p:sp>' +
      '</p:spTree></p:cSld>' +
      '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>' +
      '</p:sld>';
  }

  function slideRels(n) {
    return XML_DECL +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide' + n + '.xml"/>' +
      '</Relationships>';
  }

  function notesParagraphsXml(notes) {
    var text = String(notes || '').trim();
    if (!text) return '<a:p><a:endParaRPr lang="fr-FR"/></a:p>';
    var parts = text.split(/\n+/);
    var out = '';
    for (var i = 0; i < parts.length; i++) {
      var line = parts[i].trim();
      if (!line) continue;
      out += '<a:p><a:r><a:rPr lang="fr-FR" sz="1200" dirty="0"/><a:t>' + esc(line) + '</a:t></a:r></a:p>';
    }
    return out || '<a:p><a:endParaRPr lang="fr-FR"/></a:p>';
  }

  function notesSlideXml(notes) {
    return XML_DECL +
      '<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:cSld><p:spTree>' +
      '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
      '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
      '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Diapositive"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr>' +
      '<p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="fr-FR"/></a:p></p:txBody></p:sp>' +
      '<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>' +
      '<p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>' + notesParagraphsXml(notes) + '</p:txBody></p:sp>' +
      '</p:spTree></p:cSld>' +
      '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>' +
      '</p:notes>';
  }

  function notesSlideRels(n) {
    return XML_DECL +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="../notesMasters/notesMaster1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide' + n + '.xml"/>' +
      '</Relationships>';
  }

  function notesMaster1Xml() {
    return XML_DECL +
      '<p:notesMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:cSld><p:spTree>' +
      '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
      '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
      '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Diapositive"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr>' +
      '<p:spPr><a:xfrm><a:off x="685800" y="685800"/><a:ext cx="5486400" cy="3086100"/></a:xfrm></p:spPr>' +
      '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="fr-FR"/></a:p></p:txBody></p:sp>' +
      '<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>' +
      '<p:spPr><a:xfrm><a:off x="685800" y="4114800"/><a:ext cx="5486400" cy="3600450"/></a:xfrm></p:spPr>' +
      '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="fr-FR"/></a:p></p:txBody></p:sp>' +
      '</p:spTree></p:cSld>' +
      '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
      '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>' +
      '</p:notesMaster>';
  }

  function notesMasterRels() {
    return XML_DECL +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>' +
      '</Relationships>';
  }

  function coreXml(deck) {
    return XML_DECL +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>' + esc(deck.title || 'Exposé') + '</dc:title>' +
      '<dc:creator>Prism AI</dc:creator>' +
      '<cp:lastModifiedBy>Prism AI</cp:lastModifiedBy>' +
      '<dcterms:created xsi:type="dcterms:W3CDTF">' + new Date().toISOString().replace(/\.\d+Z$/, 'Z') + '</dcterms:created>' +
      '<dcterms:modified xsi:type="dcterms:W3CDTF">' + new Date().toISOString().replace(/\.\d+Z$/, 'Z') + '</dcterms:modified>' +
      '</cp:coreProperties>';
  }

  function appXml(n) {
    return XML_DECL +
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
      '<Application>Prism AI</Application><Slides>' + n + '</Slides>' +
      '<Company></Company></Properties>';
  }

  function buildPptx(deck) {
    deck = normalizeDeck(deck);
    if (!deck) throw new Error('PrismSlides : exposé vide.');
    var PrismZip = global.PrismZip || (typeof require !== 'undefined' ? require('./zip.js') : null);
    if (!PrismZip || typeof PrismZip.zip !== 'function') throw new Error('PrismSlides : PrismZip indisponible.');
    var n = deck.slides.length;
    var files = {
      '[Content_Types].xml': contentTypesXml(n),
      '_rels/.rels': relsRoot(),
      'ppt/presentation.xml': presentationXml(n),
      'ppt/_rels/presentation.xml.rels': presentationRels(n),
      'ppt/slideMasters/slideMaster1.xml': slideMaster1Xml(),
      'ppt/slideMasters/_rels/slideMaster1.xml.rels': slideMasterRels(),
      'ppt/slideLayouts/slideLayout1.xml': slideLayout1Xml(),
      'ppt/slideLayouts/_rels/slideLayout1.xml.rels': slideLayoutRels(),
      'ppt/theme/theme1.xml': theme1Xml(),
      'docProps/core.xml': coreXml(deck),
      'docProps/app.xml': appXml(n)
    };
    for (var i = 1; i <= n; i++) {
      files['ppt/slides/slide' + i + '.xml'] = slideXml(deck, i - 1);
      files['ppt/slides/_rels/slide' + i + '.xml.rels'] = slideRels(i);
      files['ppt/notesSlides/notesSlide' + i + '.xml'] = notesSlideXml(deck.slides[i - 1].notes);
      files['ppt/notesSlides/_rels/notesSlide' + i + '.xml.rels'] = notesSlideRels(i);
    }
    files['ppt/notesMasters/notesMaster1.xml'] = notesMaster1Xml();
    files['ppt/notesMasters/_rels/notesMaster1.xml.rels'] = notesMasterRels();
    return PrismZip.zip(files);
  }

  /* ---------- Diaporama HTML autonome ---------- */

  function buildHtmlDeck(deck) {
    deck = normalizeDeck(deck);
    if (!deck) return '';
    var slidesHtml = '';
    var dotsHtml = '';
    for (var i = 0; i < deck.slides.length; i++) {
      var s = deck.slides[i];
      var bullets = '';
      for (var b = 0; b < s.bullets.length; b++) bullets += '<li>' + esc(s.bullets[b]) + '</li>';
      var ico = s.icon ? '<span class="s-ico">' + esc(s.icon) + '</span>' : '';
      slidesHtml += '<section class="s-slide' + (i === 0 ? ' s-on' : '') + '"><h2>' + ico + esc(s.title || '') + '</h2><ul>' + bullets + '</ul></section>';
      slidesHtml += '<div class="s-notes-panel' + (i === 0 ? ' s-on' : '') + '"><div class="s-notes-head">Notes pour l\u2019oral</div>' + (s.notes ? esc(s.notes) : 'Pas de note pour cette diapositive.') + '</div>';
      dotsHtml += '<span class="s-dot' + (i === 0 ? ' s-dot-on' : '') + '" data-go="' + i + '"></span>';
    }
    return '<!DOCTYPE html>\n<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">' +
      '<title>' + esc(deck.title || 'Expos\u00e9') + '</title><style>' +
      '*{margin:0;padding:0;box-sizing:border-box}' +
      'body{min-height:100vh;display:flex;align-items:center;justify-content:center;background:#e9e7e1;color:#1c2430;font-family:"Helvetica Neue",Arial,system-ui,sans-serif;overflow:hidden;-webkit-tap-highlight-color:transparent}' +
      '.s-stage{width:min(920px,94vw)}' +
      '.s-slide{display:none;animation:sIn .35s ease both;background:#fdfcf9;border:1px solid #ddd9cf;border-radius:6px;padding:clamp(24px,5vw,56px);min-height:min(58vh,430px);box-shadow:0 24px 60px rgba(28,36,48,.16)}' +
      '.s-slide.s-on{display:block}' +
      '@keyframes sIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}' +
      '.s-slide h2{font-family:Georgia,"Times New Roman",serif;font-size:clamp(24px,4.6vw,38px);line-height:1.22;margin:0 0 6px;color:#1c2430}' +
      '.s-slide h2::after{content:"";display:block;width:56px;height:3px;background:#1f4e79;margin-top:14px}' +
      '.s-slide ul{list-style:none;margin-top:clamp(14px,3vw,26px)}' +
      '.s-slide li{position:relative;font-size:clamp(15px,2.4vw,20px);line-height:1.55;padding:6px 0 6px 26px;color:#2a3444}' +
      '.s-slide li::before{content:"";position:absolute;left:2px;top:.85em;width:12px;height:2px;background:#1f4e79}' +
      '.s-ico{margin-right:12px;font-size:.85em}' +
      '.s-notes-panel{display:none;margin-top:12px;padding:12px 16px;background:#fff;border:1px dashed #c9c5ba;border-radius:6px;font-size:13.5px;line-height:1.55;color:#6a7280;font-style:italic}' +
      '.s-notes-panel.s-on{display:block}' +
      'body.s-show-notes .s-notes-panel.s-on{display:block}' +
      '.s-notes-head{font-style:normal;font-weight:700;font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#1f4e79;margin-bottom:6px}' +
      '.s-toggle{background:#fdfcf9;border:1px solid #c9c5ba;color:#6a7280;border-radius:999px;padding:7px 16px;font-size:12.5px;cursor:pointer}' +
      '.s-bar{display:flex;align-items:center;justify-content:center;gap:14px;margin-top:20px}' +
      '.s-btn{background:#fdfcf9;border:1px solid #c9c5ba;color:#1c2430;width:44px;height:44px;border-radius:50%;font-size:18px;cursor:pointer}' +
      '.s-btn:active{transform:scale(.94)}' +
      '.s-count{font-size:13px;color:#6a7280;min-width:52px;text-align:center;font-variant-numeric:tabular-nums}' +
      '.s-dots{display:flex;gap:7px;justify-content:center;margin-top:12px}' +
      '.s-dot{width:7px;height:7px;border-radius:50%;background:#c9c5ba;cursor:pointer}' +
      '.s-dot-on{background:#1f4e79}' +
      '.s-foot{text-align:center;margin-top:12px;font-size:11.5px;color:#8b8d95}' +
      '@media print{body{background:#fff;display:block}.s-slide{display:block!important;page-break-after:always;box-shadow:none;margin-bottom:6px}.s-bar,.s-dots,.s-foot,.s-toggle{display:none}.s-notes-panel{display:block!important;border:none;padding:0 0 18px;margin-top:0;page-break-inside:avoid}}' +
      '</style></head><body><div class="s-stage">' + slidesHtml +
      '<div class="s-bar"><button class="s-btn" id="s-prev" aria-label="Pr\u00e9c\u00e9dent">&#8592;</button><span class="s-count" id="s-count">1/' + deck.slides.length + '</span><button class="s-btn" id="s-next" aria-label="Suivant">&#8594;</button></div>' +
      '<div style="text-align:center;margin-top:10px"><button class="s-toggle" id="s-notes-toggle" type="button">\ud83d\uddd2\uFE0F Notes pour l\u2019oral</button> <button class="s-toggle" id="s-speak" type="button">\ud83d\udd0a \u00c9couter la note</button></div>' +
      '<div class="s-dots">' + dotsHtml + '</div>' +
      '<div class="s-foot">' + esc(deck.title || 'Expos\u00e9') + ' \u00b7 touches &#8592; &#8594; ou balayage</div>' +
      '</div><script>(function(){var i=0;var ss=document.querySelectorAll(".s-slide");var ds=document.querySelectorAll(".s-dot");var ps=document.querySelectorAll(".s-notes-panel");var c=document.getElementById("s-count");var tb=document.getElementById("s-notes-toggle");var sb=document.getElementById("s-speak");if(tb)tb.onclick=function(){document.body.classList.toggle("s-show-notes")};if(sb)sb.onclick=function(){try{var S=window.speechSynthesis;if(!S)return;S.cancel();var p=ps[i];var t=p?p.textContent.replace(/^Notes pour l\u2019oral\\s*/,""):"";if(!t)return;var u=new SpeechSynthesisUtterance(t);u.lang="fr-FR";S.speak(u)}catch(e){}};function go(n){i=Math.max(0,Math.min(n,ss.length-1));for(var k=0;k<ss.length;k++)ss[k].classList.toggle("s-on",k===i);for(var d=0;d<ds.length;d++)ds[d].classList.toggle("s-dot-on",d===i);for(var q=0;q<ps.length;q++)ps[q].classList.toggle("s-on",q===i);c.textContent=(i+1)+"/"+ss.length}document.getElementById("s-prev").onclick=function(){go(i-1)};document.getElementById("s-next").onclick=function(){go(i+1)};for(var d=0;d<ds.length;d++)ds[d].onclick=function(){go(+this.getAttribute("data-go"))};document.addEventListener("keydown",function(e){if(e.key==="ArrowRight"||e.key===" ")go(i+1);if(e.key==="ArrowLeft")go(i-1)});var x0=null;document.addEventListener("touchstart",function(e){x0=e.touches[0].clientX},{passive:true});document.addEventListener("touchend",function(e){if(x0===null)return;var dx=e.changedTouches[0].clientX-x0;if(dx<-40)go(i+1);if(dx>40)go(i-1);x0=null},{passive:true})})();<\/script></body></html>';
  }

  function deckToMarkdown(deck) {
    deck = normalizeDeck(deck);
    if (!deck) return '';
    var out = '# ' + (deck.title || 'Exposé') + '\n\n';
    for (var i = 0; i < deck.slides.length; i++) {
      var s = deck.slides[i];
      out += '## ' + (i + 1) + '. ' + (s.title || 'Diapositive') + '\n';
      for (var b = 0; b < s.bullets.length; b++) out += '- ' + s.bullets[b] + '\n';
      if (s.notes) out += '\n> À dire : ' + s.notes + '\n';
      out += '\n';
    }
    out += '---\n\nCréé avec Prism AI — https://quentinhavart11-cyber.github.io/Prism-AI/\n';
    return out;
  }

  var api = {
    parseDeck: parseDeck,
    isValidDeck: isValidDeck,
    buildPptx: buildPptx,
    buildHtmlDeck: buildHtmlDeck,
    deckToMarkdown: deckToMarkdown
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismSlides = api;
})(typeof window !== 'undefined' ? window : this);
