(function (global) {
  'use strict';

  var STYLE_TAGS = {
    histoire: '#histoire',
    top: '#top3',
    astuce: '#astuce',
    mythe: '#mythe',
    frisson: '#frisson',
    science: '#science',
    serial: '#drameserie'
  };
  var STOP_WORDS = {
    le: true, la: true, les: true, des: true, du: true, une: true, un: true,
    et: true, est: true, dans: true, pour: true, avec: true, sur: true, qui: true,
    que: true, au: true, aux: true, ce: true, cette: true, mon: true, ma: true,
    mes: true, ton: true, ta: true, tes: true, je: true, tu: true, il: true,
    elle: true, nous: true, vous: true, ils: true, elles: true, mais: true,
    comme: true, plus: true, très: true, trop: true, sans: true, sous: true
  };
  var HERO_CAST = {
    akira: { name: 'Akira', key: 'akira' },
    citron: { name: 'Citron', key: 'citron' },
    fraise: { name: 'Fraise', key: 'fraise' },
    mangue: { name: 'Mangue', key: 'mangue' },
    pasteque: { name: 'Pastèque', key: 'pasteque' },
    avocat: { name: 'Avocat', key: 'avocat' },
    heros: { name: 'Léo', key: 'heros' },
    heroine: { name: 'Lina', key: 'heroine' },
    garcon: { name: 'Noah', key: 'garcon' },
    darel: { name: 'Darel', key: 'darel' },
    lina: { name: 'Lina', key: 'lina' },
    romane: { name: 'Romane', key: 'romane' },
    thomas: { name: 'Thomas', key: 'thomas' },
    emilie: { name: 'Émilie', key: 'emilie' },
    adrien: { name: 'Adrien', key: 'adrien' }
  };
  var SHADOW_ORDER = ['darel', 'lina', 'romane', 'thomas', 'emilie', 'adrien'];
  var HERO_GENDERS = {
    akira: 'masculin', citron: 'feminin', fraise: 'feminin', mangue: 'masculin',
    pasteque: 'feminin', avocat: 'masculin', heros: 'masculin', heroine: 'feminin',
    garcon: 'masculin', darel: 'masculin', lina: 'feminin', romane: 'feminin',
    thomas: 'masculin', emilie: 'feminin', adrien: 'masculin'
  };

  function genderForCharacter(key) {
    return HERO_GENDERS[String(key || '').toLowerCase()] || 'neutre';
  }

  function castForHero(key) {
    var primary = HERO_CAST[key] || HERO_CAST.akira;
    var shadowIndex = SHADOW_ORDER.indexOf(key);
    var secondary = shadowIndex !== -1 ? HERO_CAST[SHADOW_ORDER[(shadowIndex + 1) % SHADOW_ORDER.length]] : (key === 'heros' || key === 'garcon' || key === 'akira' ? HERO_CAST.heroine : HERO_CAST.heros);
    return [
      { speaker: 'hero', name: primary.name, hero: primary.key, gender: genderForCharacter(primary.key) },
      { speaker: 'companion', name: secondary.name, hero: secondary.key, gender: genderForCharacter(secondary.key) }
    ];
  }

  function castKey(member) {
    var key = member && (member.hero || member.key);
    return typeof key === 'string' ? key : '';
  }

  function validCast(cast) {
    return Array.isArray(cast) && cast.length >= 2 && cast[0] && cast[1] &&
      typeof cast[0] === 'object' && !Array.isArray(cast[0]) &&
      typeof cast[1] === 'object' && !Array.isArray(cast[1]);
  }

  function normalizeCast(cast, fallback) {
    var baseCast = validCast(fallback) ? fallback : castForHero('akira');
    var source = Array.isArray(cast) ? cast : [];
    return [0, 1].map(function (index) {
      var base = baseCast[index] || {};
      var candidate = source[index];
      var member = candidate && typeof candidate === 'object' && !Array.isArray(candidate) ? candidate : {};
      var key = castKey(member) || castKey(base);
      return Object.assign({}, base, member, {
        speaker: index === 0 ? 'hero' : 'companion',
        name: clean(member.name || base.name || 'Personnage', 60),
        hero: key,
        gender: member.gender || base.gender || genderForCharacter(key)
      });
    });
  }

  function continuityCast(continuity) {
    var fallback = castForHero(continuity && continuity.hero);
    return normalizeCast(continuity && continuity.cast, fallback);
  }

  function normalizeDialogue(value, continuity) {
    var cast = continuityCast(continuity);
    var source = Array.isArray(value) ? value : [];
    var out = [];
    for (var i = 0; i < source.length && out.length < 3; i++) {
      var item = source[i] || {};
      var text = limitWords(clean(typeof item === 'string' ? item : (item.text || item.say || item.line), 180), 10);
      if (!text) continue;
      var speaker = item.speaker === 'companion' || item.speaker === 'second' || item.name === cast[1].name ? 'companion' : 'hero';
      var actor = speaker === 'companion' ? cast[1] : cast[0];
      var actorKey = castKey(actor);
      var normalized = { speaker: speaker, name: actor.name, text: text, hero: actorKey, gender: actor.gender || genderForCharacter(actorKey) };
      if (item.delivery) normalized.delivery = item.delivery;
      out.push(normalized);
    }
    return out;
  }

  function isGenericLine(value) {
    var text = norm(value).replace(/\s+/g, ' ').trim();
    if (text.length < 3) return true;
    if (/apporte un.element nouveau|laisse-moi voir|que va-t-on decouvrir/.test(text)) return true;
    return /^(attends|on continue|on avance|dis-moi ce que tu vois|on verifie ca ensemble|tu es d'accord avec ce classement|qu['’]est-ce qui arrive apres|pour qui votes-tu \?)$/.test(text);
  }

  function isGenericNarration(value) {
    var text = norm(value);
    return /apporte un.element nouveau|laisse-moi voir|que va-t-on decouvrir|bruit dans le noir|quelque chose (bouge|se passe)|une porte s.ouvre|un indice contredit|obstacle devient/.test(text);
  }

  function contextualHeroLine(scene) {
    var action = norm(((scene && scene.action) || '') + ' ' + ((scene && scene.img) || '') + ' ' + ((scene && scene.text) || ''));
    if (/bruit|voix|signal/.test(action)) return 'J’entends quelque chose qui ne devrait pas exister.';
    if (/porte|ouvre/.test(action)) return 'Cette porte ne devrait pas être ouverte.';
    if (/danse|choregraphie|musique/.test(action)) return 'Regarde ce mouvement, il est parfait.';
    if (/frappe|combat|poing|attaque/.test(action)) return 'Il faut frapper maintenant !';
    if (/court|cours|fuit|poursuit/.test(action)) return 'Il court vers nous, il faut agir !';
    if (/tombe|chute/.test(action)) return 'Il est au sol, il faut l’aider !';
    var beat = String((scene && scene.beat) || '').toLowerCase();
    var lines = {
      hook: 'Je viens de voir quelque chose d’important.',
      setup: 'Je dois vérifier cette hypothèse.',
      indice: 'Cette preuve contredit ce qu’on pensait.',
      obstacle: 'Le plan initial ne peut plus fonctionner.',
      escalade: 'On n’a plus le temps d’hésiter.',
      twist: 'Attends… cette information change tout.',
      choix: 'Je dois choisir maintenant.',
      climax: 'Maintenant, je dis toute la vérité.',
      reversal: 'Le résultat change encore les choses.',
      resolution: 'Les faits sont enfin cohérents.',
      verification: 'Faisons un dernier test.',
      aftermath: 'J’assume mes choix.',
      payoff: 'Il reste une question importante.',
      cliffhanger: 'Et si la prochaine révélation changeait tout ?'
    };
    return lines[beat] || 'Que fait-il vraiment ?';
  }

  function genericDialogue(lines) {
    if (!Array.isArray(lines) || lines.length !== 2) return true;
    return isGenericLine(lines[0] && lines[0].text) || isGenericLine(lines[1] && lines[1].text) || isGenericNarration(lines[0] && lines[0].text) || isGenericNarration(lines[1] && lines[1].text) || (lines[0] && lines[1] && lines[0].speaker === lines[1].speaker);
  }

  function contextualResponse(scene, previous) {
    var beat = scene && scene.beat ? String(scene.beat).toLowerCase() : '';
    var action = norm(((scene && scene.action) || '') + ' ' + ((scene && scene.img) || '') + ' ' + ((scene && scene.text) || ''));
    if (beat === 'voix' || /bruit|voix|signal/.test(action)) return 'D’où vient ce signal ? Ne bouge pas.';
    if (/porte|ouvre/.test(action)) return 'Qui a ouvert cette porte ?';
    if (/danse|choregraphie|musique/.test(action)) return 'Tu sens ce rythme ?';
    if (/frappe|combat|poing|attaque/.test(action)) return 'Tu frappes ou tu fuis ?';
    if (/court|cours|fuit|poursuit/.test(action)) return 'On le suit ou on le bloque ?';
    var responses = {
      hook: 'Qu’est-ce qui t’a fait penser cela ?',
      setup: 'Quelle preuve va confirmer ta thèse ?',
      indice: 'Cette preuve contredit ce qu’on pensait.',
      obstacle: 'Le plan initial ne peut plus fonctionner.',
      escalade: 'On n’a plus le temps d’hésiter.',
      twist: 'Attends… cette information change tout.',
      choix: 'Tu choisis quoi : fuir ou affronter ?',
      climax: 'Maintenant, on avance ensemble.',
      reversal: 'Le résultat ne correspond pas à ce qu’on attendait.',
      resolution: 'Les faits sont enfin cohérents.',
      verification: 'Faisons un dernier test pour être sûrs.',
      aftermath: 'Tu assures tes choix, et je reste avec toi.',
      cliffhanger: 'Et si la prochaine révélation contredisait tout ?'
    };
    if (previous && previous.text && (beat === 'indice' || beat === 'obstacle')) {
      return 'Après « ' + short(String(previous.text || '').replace(/\*/g, ''), 42) + ' », quelle preuve retient-on ?';
    }
    return responses[beat] || 'Que change cette information pour la suite ?';
  }

  function dialogueForScene(scene, continuity, index, previous) {
    var cast = continuityCast(continuity);
    var existing = normalizeDialogue(scene && scene.dialogue, continuity);
    if (!genericDialogue(existing)) return existing;
    var heroSource = clean(scene && scene.heroLine ? scene.heroLine : (scene && scene.say), 180).replace(/\*/g, '');
    var heroText = limitWords(heroSource, 10) || contextualHeroLine(scene);
    if (isGenericLine(heroText) || isGenericNarration(heroSource)) heroText = contextualHeroLine(scene);
    var companionText = limitWords(contextualResponse(scene, previous), 10);
    for (var i = 0; i < existing.length; i++) {
      var line = existing[i];
      if (isGenericLine(line.text) || isGenericNarration(line.text)) continue;
      if (line.speaker === 'companion') companionText = line.text;
      else heroText = line.text;
    }
    return [
      { speaker: 'hero', name: cast[0].name, text: heroText, hero: castKey(cast[0]), gender: cast[0].gender || genderForCharacter(castKey(cast[0])) },
      { speaker: 'companion', name: cast[1].name, text: companionText, hero: castKey(cast[1]), gender: cast[1].gender || genderForCharacter(castKey(cast[1])) }
    ];
  }

  function attachDialogue(scenes, continuity) {
    var list = Array.isArray(scenes) ? scenes : [];
    for (var i = 0; i < list.length; i++) {
      if (list[i]) list[i].dialogue = dialogueForScene(list[i], continuity, i, list[i - 1]);
    }
    return list;
  }

  function clean(value, max) {
    var out = String(value == null ? '' : value).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (max && out.length > max) out = out.slice(0, max - 1).trim() + '…';
    return out;
  }

  function limitWords(value, max) {
    var out = clean(value);
    if (!max) return out;
    var words = out.split(' ');
    if (words.length <= max) return out;
    var ending = /[!?]$/.test(out) ? out.charAt(out.length - 1) : '…';
    return words.slice(0, max).join(' ').replace(/[\s,;:—–-]+$/, '') + ending;
  }

  function short(value, max) {
    var out = clean(value).replace(/\*/g, '');
    if (out.length > max) {
      out = out.slice(0, max).trim();
      var space = out.lastIndexOf(' ');
      if (space > max * 0.55) out = out.slice(0, space).trim();
    }
    return out;
  }

  function norm(value) {
    var out = String(value || '').toLowerCase();
    try { out = out.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
    return out;
  }

  function has(text, words) {
    for (var i = 0; i < words.length; i++) if (text.indexOf(words[i]) !== -1) return true;
    return false;
  }

  function targetScenes(seconds) {
    var value = Number(seconds);
    return value === 15 ? 4 : (value === 60 ? 14 : 7);
  }

  function distributeSceneDurations(total, count) {
    total = Math.max(0, Math.round(Number(total) || 0));
    count = Math.max(1, Math.floor(Number(count) || 1));
    if (count === 1) return [total];
    if (total < count * 2400) {
      var shortBase = Math.floor(total / count);
      var shortRemainder = total % count;
      var shortDurations = [];
      for (var s = 0; s < count; s++) shortDurations.push(shortBase + (s < shortRemainder ? 1 : 0));
      return shortDurations;
    }
    var hook = Math.max(2400, Math.min(3600, Math.round(total * 0.18)));
    var remaining = total - hook;
    var base = Math.floor(remaining / (count - 1));
    var durations = [hook];
    for (var i = 1; i < count; i++) durations.push(i === count - 1 ? remaining - base * (count - 2) : base);
    return durations;
  }

  function sceneDurations(seconds) {
    var value = Number(seconds);
    var total = isFinite(value) && value > 0 ? Math.max(0, Math.round(value * 1000)) : 30000;
    return distributeSceneDurations(total, targetScenes(seconds));
  }

  function inferSetting(topic, style) {
    var t = norm(topic);
    if (has(t, ['ecole', 'classe', 'prof', 'eleve', 'cours'])) return 'une salle de classe au matin, tableau vert et bancs en bois';
    if (has(t, ['ville', 'rue', 'cite', 'immeuble', 'gratte', 'city'])) return 'une rue de ville au crépuscule, immeubles et lampadaires';
    if (has(t, ['foret', 'bois', 'arbre', 'jungle', 'montagne'])) return 'une forêt brumeuse avec de grands arbres et une lumière rasante';
    if (has(t, ['espace', 'planet', 'galaxie', 'neptune', 'venus', 'soleil'])) return 'un vaisseau spatial futuriste avec des hublots et des étoiles';
    if (has(t, ['mer', 'ocean', 'plage', 'ile', 'plongeur', 'grotte'])) return 'un rivage sauvage au crépuscule avec des rochers et des vagues';
    if (has(t, ['maison', 'chambre', 'cave', 'couloir', 'hotel', 'voisin'])) return 'une maison isolée la nuit avec un couloir et une lampe tamisée';
    if (style === 'serial') return 'une villa tropicale originale avec piscine, balcons et lumières de soir';
    if (style === 'top') return 'un studio lumineux avec un podium et des écrans géants';
    if (style === 'astuce') return 'un atelier organisé avec une table en bois et des outils colorés';
    if (style === 'mythe') return 'un décor documentaire neutre avec une table et des archives';
    if (style === 'frisson') return 'une maison isolée la nuit avec un couloir et une lampe tamisée';
    if (style === 'science') return 'un laboratoire futuriste avec des instruments lumineux';
    return 'un décor unique fidèle à « ' + clean(topic, 80) + ' », avec les mêmes objets reconnaissables';
  }

  function inferNarrativeStyle(topic, style) {
    var selected = String(style || 'histoire');
    if (selected !== 'histoire') return selected;
    var t = norm(topic);
    if (has(t, ['love', 'amour', 'couple', 'relation', 'romance', 'island', 'villa', 'coeur', 'passion'])) return 'serial';
    if (has(t, ['recette', 'cuisine', 'ingredient', 'salade', 'fruit', 'fraise', 'mangue', 'pasteque', 'avocat', 'citron', 'smoothie', 'mixeur'])) return 'astuce';
    if (has(t, ['science', 'espace', 'planet', 'neptune', 'venus', 'corps', 'cerveau', 'energie', 'tardigrade', 'experience', 'decouverte'])) return 'science';
    if (has(t, ['mythe', 'croyait', 'croit', 'vrai ou faux'])) return 'mythe';
    return selected;
  }

  function createContinuity(options) {
    options = options || {};
    var previous = options.previous && options.previous.continuity ? options.previous.continuity : (options.previous || {});
    var topic = clean(options.topic || previous.topic, 120);
    var style = options.style || previous.style || 'histoire';
    var character = clean(options.character || previous.character, 500) || clean(options.hero, 500) || 'le personnage principal du film';
    var setting = clean(options.setting || (options.visual && options.visual.setting) || previous.setting, 180) || inferSetting(topic, style);
    var art = clean(options.art || previous.art, 100) || 'un style visuel unique et cohérent';
    var title = clean(options.title || previous.title, 60) || topic || 'Histoire Prism';
    var hero = clean(options.hero || previous.hero, 30) || 'akira';
    var requestedCast = Array.isArray(options.cast) ? options.cast : (Array.isArray(previous.cast) ? previous.cast : null);
    var cast = normalizeCast(requestedCast, castForHero(hero));
    return {
      topic: topic,
      style: style,
      narrativeStyle: inferNarrativeStyle(topic, style),
      title: title,
      character: character,
      hero: hero,
      cast: cast,
      setting: setting,
      art: art,
      visualAnchors: 'même visage, même tenue, mêmes accessoires, même décor, même lumière et même palette'
    };
  }

  function deliveryForBeat(beat) {
    var delivery = { naturalTiming: true, pauseAfter: 60 };
    if (beat === 'hook') { delivery.tone = 'impact'; delivery.pauseAfter = 120; }
    else if (beat === 'twist' || beat === 'reversal') { delivery.tone = 'suspense'; delivery.pauseAfter = 180; }
    else if (beat === 'climax') { delivery.tone = 'force'; delivery.pauseAfter = 160; }
    else if (beat === 'resolution' || beat === 'verification') { delivery.tone = 'clarté'; delivery.pauseAfter = 100; }
    else if (beat === 'cliffhanger') { delivery.tone = 'question'; delivery.pauseAfter = 240; }
    return delivery;
  }

  function makeScene(beat, continuity) {
    var scene = {
      text: beat.text,
      say: beat.say,
      img: continuity.setting + ', action : ' + beat.action + ', émotion : ' + beat.emotion + ', ' + continuity.visualAnchors + '.',
      beat: beat.beat,
      emotion: beat.emotion,
      action: beat.action,
      setting: continuity.setting,
      delivery: deliveryForBeat(beat.beat)
    };
    if (beat.cause) scene.cause = beat.cause;
    if (beat.consequence) scene.consequence = beat.consequence;
    return scene;
  }

  var CAUSAL_ARC = [
    { beat: 'hook', text: '{subjectShort} : *mensonge* ?', say: '{hero} découvre {discoveryShort} sur « {subject} » ; {companion} veut le cacher.', action: 'court après {discovery}', emotion: 'choqué', hero: 'La vérité…', companion: 'Ne dis rien !' },
    { beat: 'setup', text: 'Objectif : *prouver*', say: '{hero} doit {plan} avant que {companion} ne révèle {secret}.', action: 'prépare la vérification', emotion: 'déterminé', hero: 'Je dois vérifier.', companion: 'Et si tu te trompes ?' },
    { beat: 'indice', text: 'Un *mensonge* apparaît', say: '{hero} examine {evidence} : une contradiction révèle {secret}.', action: 'compare les indices', emotion: 'surpris', hero: 'Cette preuve ne correspond pas !', companion: 'Je sais ce que tu cherches.' },
    { beat: 'obstacle', text: 'Le *plan* échoue', say: '{plan} échoue : {hero} doit trouver une autre issue.', action: 'cherche une autre issue', emotion: 'inquiet', hero: 'Mon plan est bloqué !', companion: 'On change de plan.' },
    { beat: 'escalade', text: 'Le *temps* manque', say: '{hero} court après {evidence} ; {companion} protège {secret}.', action: 'court après les indices', emotion: 'déterminé', hero: 'Je cours après les indices !', companion: 'Je protège le secret !' },
    { beat: 'twist', text: 'La *trahison* est révélée', say: '{companion} cachait {secret} et a manipulé {hero}.', action: 'révèle le secret caché', emotion: 'choqué', hero: 'Tu m’as menti depuis le début ?', companion: 'Je protégeais le groupe.' },
    { beat: 'choix', text: 'Vérité ou *silence* ?', say: '{hero} doit révéler {truth} ou protéger {companion}.', action: 'choisit entre deux issues', emotion: 'hésitant', hero: 'Je ne peux pas me taire !', companion: 'Et si tu blesses quelqu’un ?' },
    { beat: 'climax', text: 'La *vérité* explose', say: '{hero} révèle {truth} ; {companion} doit répondre.', action: 'affronte le groupe', emotion: 'déterminé', hero: 'Je dis toute la vérité !', companion: 'Alors assumons les conséquences !' },
    { beat: 'reversal', text: 'Le *résultat* bascule', say: '{discovery} change les alliances. Un adversaire profite du chaos.', action: 'réagit à un retournement', emotion: 'surpris', hero: 'Ce n’est pas fini !', companion: 'Vérifions les faits !' },
    { beat: 'resolution', text: 'La *preuve* tranche', say: '{evidence} résolvent enfin le conflit principal.', action: 'présente les preuves', emotion: 'soulagé', hero: 'Les faits sont cohérents.', companion: 'La conclusion tient.' },
    { beat: 'verification', text: 'On *vérifie* les faits', say: '{hero} et {companion} comparent {evidence}.', action: 'compare les preuves', emotion: 'concentré', hero: 'Faisons un dernier test.', companion: 'Bonne idée, sans supposition.' },
    { beat: 'aftermath', text: 'Le *coût* du choix', say: '{truth} a un prix : {hero} assume les conséquences.', action: 'assume ses choix', emotion: 'réfléchi', hero: 'J’assume mes choix.', companion: 'Tu n’es pas seul.' },
    { beat: 'payoff', text: 'Une *dernière* révélation', say: '{discovery} confirme la résolution, mais {secret} demeure une question.', action: 'reconsidère la question finale', emotion: 'intéressé', hero: 'Je comprends la situation.', companion: 'Reste-t-il une part d’ombre ?' },
    { beat: 'cliffhanger', text: 'À toi de *décider*', say: 'Le conflit est résolu… mais une nouvelle question sur « {subject} » reste ouverte.', action: 'annonce la suite', emotion: 'surpris', hero: 'La suite va te surprendre.', companion: 'Tu restes pour la réponse ?' }
  ];

  function storyProps(topic, style) {
    var vocabulary = narrativeVocabulary(style);
    var props = {
      discovery: vocabulary.discovery,
      hypothesis: vocabulary.hypothesis,
      evidence: vocabulary.evidence,
      plan: vocabulary.plan,
      truth: vocabulary.truth,
      secret: 'le secret caché',
      location: 'le décor de l’histoire',
      discoveryShort: 'l’indice',
      evidenceShort: 'les indices',
      secretShort: 'le secret',
      planShort: 'la vérification'
    };
    var t = norm(topic);
    if (has(t, ['club', 'groupe', 'equipe'])) {
      props.discovery = 'un message laissé sur la table';
      props.evidence = 'le message et le registre du club';
      props.plan = 'comparer le message au registre';
      props.secret = 'la page arrachée';
      props.location = 'le club';
      props.discoveryShort = 'le message';
      props.evidenceShort = 'le message et le registre';
      props.secretShort = 'la page arrachée';
      props.planShort = 'la vérification';
    } else if (has(t, ['foret', 'bois', 'arbre', 'moulin'])) {
      props.discovery = 'une empreinte dans la boue';
      props.evidence = 'les empreintes et la carte';
      props.plan = 'suivre les empreintes avant la nuit';
      props.secret = 'la carte cachée';
      props.location = 'la forêt';
      props.discoveryShort = 'l’empreinte';
      props.evidenceShort = 'les empreintes';
      props.secretShort = 'la carte';
      props.planShort = 'la piste';
    } else if (has(t, ['train', 'gare'])) {
      props.discovery = 'un billet inattendu';
      props.evidence = 'le billet et le tableau des départs';
      props.plan = 'vérifier le train avant le départ';
      props.secret = 'le billet falsifié';
      props.location = 'la gare';
      props.discoveryShort = 'le billet';
      props.evidenceShort = 'le billet';
      props.secretShort = 'le faux billet';
      props.planShort = 'la vérification';
    } else if (has(t, ['ecole', 'classe', 'eleve', 'prof', 'cahier'])) {
      props.discovery = 'une note mystérieuse';
      props.evidence = 'la note et le cahier de classe';
      props.plan = 'comparer la note au cahier';
      props.secret = 'la page manquante';
      props.location = 'la classe';
      props.discoveryShort = 'la note';
      props.evidenceShort = 'la note et le cahier';
      props.secretShort = 'la page';
      props.planShort = 'la vérification';
    } else if (has(t, ['espace', 'neptune', 'venus', 'planet', 'vaisseau'])) {
      props.discovery = 'un signal inattendu';
      props.evidence = 'le signal et les mesures';
      props.plan = 'vérifier le signal avant la conclusion';
      props.secret = 'la source du signal';
      props.location = 'le vaisseau';
      props.discoveryShort = 'le signal';
      props.evidenceShort = 'les mesures';
      props.secretShort = 'le signal';
      props.planShort = 'le protocole';
    } else if (has(t, ['maison', 'hotel', 'couloir', 'cave', 'porte'])) {
      props.discovery = 'une porte entrouverte';
      props.evidence = 'la porte et les traces';
      props.plan = 'examiner la porte avant la nuit';
      props.secret = 'la cachette';
      props.location = 'la maison';
      props.discoveryShort = 'la porte';
      props.evidenceShort = 'les traces';
      props.secretShort = 'la cachette';
      props.planShort = 'l’examen';
    } else if (has(t, ['recette', 'cuisine', 'ingredient', 'salade', 'fruit', 'fraise', 'mangue', 'pasteque', 'avocat', 'citron', 'smoothie', 'mixeur'])) {
      props.discovery = 'un ingrédient inattendu';
      props.evidence = 'la recette et les quantités';
      props.plan = 'tester la recette étape par étape';
      props.secret = 'l’ingrédient secret';
      props.truth = 'l’explication du résultat';
      props.location = 'la cuisine';
      props.discoveryShort = 'l’ingrédient';
      props.evidenceShort = 'la recette';
      props.secretShort = 'l’ingrédient secret';
      props.planShort = 'le test';
    } else if (has(t, ['love', 'amour', 'couple', 'relation', 'romance', 'island', 'villa', 'coeur', 'passion'])) {
      props.discovery = 'un message qui change tout';
      props.evidence = 'les messages et les aveux';
      props.plan = 'comprendre les sentiments avant le vote';
      props.secret = 'un secret de couple';
      props.truth = 'la vérité sur les relations';
      props.location = 'la villa';
      props.discoveryShort = 'le message';
      props.evidenceShort = 'les aveux';
      props.secretShort = 'le secret de couple';
      props.planShort = 'le vote';
    } else if (has(t, ['chevalier', 'guerre', 'duel', 'sabre', 'epee', 'roi', 'reine', 'chateau'])) {
      props.discovery = 'un sceau mystérieux';
      props.evidence = 'le sceau et les témoins';
      props.plan = 'vérifier l’alliance avant le duel';
      props.secret = 'la trahison du roi';
      props.truth = 'la vérité sur l’alliance';
      props.location = 'le château';
      props.discoveryShort = 'le sceau';
      props.evidenceShort = 'les témoins';
      props.secretShort = 'la trahison';
      props.planShort = 'le duel';
    } else if (has(t, ['meurtre', 'enquete', 'suspect', 'police', 'assassin', 'detective'])) {
      props.discovery = 'une preuve dérangeante';
      props.evidence = 'la preuve et les témoignages';
      props.plan = 'recouper les témoignages';
      props.secret = 'l’identité du coupable';
      props.truth = 'la vérité sur les faits';
      props.location = 'la scène du crime';
      props.discoveryShort = 'la preuve';
      props.evidenceShort = 'les témoignages';
      props.secretShort = 'le coupable';
      props.planShort = 'l’enquête';
    } else if (has(t, ['danse', 'choregraphie', 'musique', 'battle'])) {
      props.discovery = 'une chorégraphie impossible';
      props.evidence = 'les pas et la musique';
      props.plan = 'reproduire la chorégraphie avant le battle';
      props.secret = 'le chorégraphe caché';
      props.truth = 'la vérité sur la chorégraphie';
      props.location = 'la grande salle dorée';
      props.discoveryShort = 'la chorégraphie';
      props.evidenceShort = 'les pas';
      props.secretShort = 'le chorégraphe';
      props.planShort = 'le battle';
    }
    if (style === 'histoire' && props.discovery === vocabulary.discovery && props.evidence === vocabulary.evidence && props.plan === vocabulary.plan) {
      var subject = short(clean(topic, 60), 42) || 'cette situation';
      props.discovery = 'un détail sur ' + subject;
      props.evidence = 'les indices sur ' + subject;
      props.plan = 'vérifier les faits sur ' + subject;
      props.secret = 'la réponse cachée sur ' + subject;
      props.truth = 'la vérité sur ' + subject;
      props.location = inferSetting(topic, style);
      props.discoveryShort = 'le détail';
      props.evidenceShort = 'les indices';
      props.secretShort = 'la réponse';
      props.planShort = 'la vérification';
      props.locationShort = 'le groupe';
    }
    if (!props.locationShort) props.locationShort = props.location === 'le décor de l’histoire' ? 'le groupe' : props.location;
    return props;
  }

  function causalDialogueForBeat(beat, data) {
    var name = String(beat && beat.beat || '').toLowerCase();
    var evidence = data.evidenceShort || 'les indices';
    var secret = data.secretShort || 'le secret';
    var discovery = data.discoveryShort || 'l’indice';
    var narrativeStyle = data.narrativeStyle || 'histoire';
    if (narrativeStyle === 'science' || narrativeStyle === 'mythe' || narrativeStyle === 'astuce' || narrativeStyle === 'top') {
      var verificationLines = {
        hook: { hero: 'Je vérifie ' + discovery + '.', companion: 'Montre-moi les preuves.' },
        setup: { hero: 'Je dois vérifier les étapes.', companion: 'Et si le résultat contredit ?' },
        indice: { hero: 'Cette mesure contredit mon hypothèse.', companion: 'Que caches-tu : ' + secret + ' ?' },
        obstacle: { hero: 'Le test ne fonctionne pas encore.', companion: 'Refaisons une mesure.' },
        escalade: { hero: 'Je cours après ' + evidence + ' !', companion: 'Je vérifie le résultat !' },
        twist: { hero: 'Cette variable change tout ?', companion: 'Je dois vérifier cette cause.' },
        choix: { hero: 'Je préfère une nouvelle mesure.', companion: 'Et si la conclusion est fausse ?' },
        climax: { hero: 'Je présente les preuves !', companion: 'Vérifions le résultat ensemble.' },
        reversal: { hero: 'Ce résultat nuance tout !', companion: 'Regardons la mesure de nouveau.' },
        resolution: { hero: 'Les résultats sont cohérents.', companion: 'La conclusion tient.' },
        verification: { hero: 'Comparons ' + evidence + '.', companion: 'Bonne idée, sans supposition.' },
        aftermath: { hero: 'J’assume cette conclusion.', companion: 'Les doutes restent utiles.' },
        payoff: { hero: 'Une question reste ouverte.', companion: 'Quelle expérience faut-il faire ?' },
        cliffhanger: { hero: 'La prochaine expérience va surprendre.', companion: 'Tu restes pour le résultat ?' }
      };
      return verificationLines[name] || null;
    }
    var lines = {
      hook: { hero: discovery.charAt(0).toUpperCase() + discovery.slice(1) + '…', companion: 'Ne dis rien !' },
      setup: { hero: 'Je vérifie ' + evidence + '.', companion: 'Et si cela ne correspond pas ?' },
      indice: { hero: 'Cette preuve contredit mon hypothèse.', companion: 'Que caches-tu : ' + secret + ' ?' },
      obstacle: { hero: 'Mon plan est bloqué.', companion: 'On change de plan.' },
      escalade: { hero: 'Je cours après ' + evidence + ' !', companion: 'Je protège ' + secret + ' !' },
      twist: { hero: 'Tu caches ' + secret + ' ?', companion: 'Je protégeais ' + (data.locationShort || 'le groupe') + '.' },
      choix: { hero: 'Je dois révéler la vérité.', companion: 'Et si cela blesse quelqu’un ?' },
      climax: { hero: 'Je dis toute la vérité !', companion: 'Alors assumons les conséquences !' },
      reversal: { hero: 'Cette information change tout !', companion: 'Vérifions les faits !' },
      resolution: { hero: 'Les preuves sont cohérentes.', companion: 'Le conflit est résolu.' },
      verification: { hero: 'Comparons ' + evidence + '.', companion: 'Bonne idée, sans supposition.' },
      aftermath: { hero: 'J’assume mes choix.', companion: 'Tu n’es pas seul.' },
      payoff: { hero: 'Une question reste ouverte.', companion: 'Que cache ' + secret + ' ?' },
      cliffhanger: { hero: 'La suite va te surprendre.', companion: 'Tu restes pour la réponse ?' },
      voix: { hero: 'J’entends une voix.', companion: 'D’où vient le signal ?' },
      reprise: { hero: 'Nous reprenons le fil.', companion: 'Et cette fois, nous connaissons les risques.' }
    };
    return lines[name] || null;
  }

  function narrativeVocabulary(style) {
    var words = { discovery: 'une anomalie', hypothesis: 'une hypothèse', evidence: 'les indices', plan: 'vérifier les faits', truth: 'la vérité' };
    if (style === 'top') return { discovery: 'un résultat surprenant', hypothesis: 'un classement provisoire', evidence: 'les critères vérifiables', plan: 'le classement', truth: 'la raison du résultat' };
    if (style === 'astuce') return { discovery: 'un résultat inattendu', hypothesis: 'une méthode à tester', evidence: 'les résultats du test', plan: 'le protocole', truth: 'l’explication du résultat' };
    if (style === 'mythe') return { discovery: 'une affirmation douteuse', hypothesis: 'un mythe à vérifier', evidence: 'les preuves disponibles', plan: 'la vérification', truth: 'l’explication corrigée' };
    if (style === 'frisson') return { discovery: 'une anomalie nocturne', hypothesis: 'une explication rationnelle', evidence: 'les traces et indices', plan: 'le plan de fuite', truth: 'l’explication du mystère' };
    if (style === 'science') return { discovery: 'un résultat inattendu', hypothesis: 'une hypothèse scientifique', evidence: 'les résultats mesurés', plan: 'le protocole', truth: 'l’explication proposée' };
    if (style === 'serial') return { discovery: 'un secret de groupe', hypothesis: 'des alliances provisoires', evidence: 'les messages et indices', plan: 'la stratégie du groupe', truth: 'la vérité sur les relations' };
    return words;
  }

  function serialArc() {
    var overrides = {
      0: { text: '{subjectShort} : *qui trahit* ?', say: '{hero} a trouvé un message sur « {subject} »… mais {companion} veut le faire taire.', hero: 'La vérité…', companion: 'Ne dis rien !' },
      1: { text: 'Les *alliances* se forment', say: '{hero} et {companion} définissent leurs objectifs et leurs limites.', hero: 'Nous devons rester ensemble pour avancer.', companion: 'Et si l’un de nous ment ?' },
      2: { text: 'Un *message* change tout', say: 'Un message révèle une relation cachée entre {hero} et {companion}.', hero: 'Cette relation n’apparaissait nulle part.', companion: 'Le message prouve le contraire.' },
      3: { text: 'Une *alliance* se fissure', say: 'Une promesse est rompue et {hero} doit choisir son camp.', hero: 'Je ne peux plus faire confiance à cette alliance.', companion: 'Alors dis-moi la vérité maintenant.' },
      4: { text: 'Le *secret* se propage', say: 'Le secret de « {subject} » se répand et chaque décision a des conséquences.', action: 'poursuit la source du secret', hero: 'Tout le groupe va le savoir.', companion: 'Alors autant choisir qui entend la vérité.' },
      5: { text: 'Une *trahison* est révélée', say: '{companion} a caché une information essentielle depuis le début.', hero: 'Tu m’as menti depuis le début ?', companion: 'Je protégeais le groupe, pas ton confiance.' },
      6: { text: 'Amour ou *vérité* ?', say: '{hero} doit choisir entre protéger {companion} et révéler {truth}.', hero: 'Je ne peux pas choisir sans dire la vérité.', companion: 'Et si la vérité nous sépare ?' },
      7: { text: 'La *confession* publique', say: '{hero} révèle le secret et oblige {companion} à répondre devant le groupe.', action: 'affronte le groupe', hero: 'Je dis tout, sans filtre.', companion: 'Alors nous assumons ensemble.' },
      8: { text: 'Le *vote* change', say: 'La confession modifie les alliances et le vote du public.', action: 'observe le vote', hero: 'Le résultat ne correspond plus à nos plans.', companion: 'Le public doit voir les deux versions.' },
      9: { text: 'La *vérité* est révélée', say: 'Les messages et les indices expliquent enfin les relations de « {subject} ».', action: 'révèle la vérité', hero: 'Maintenant, tout le monde comprend.', companion: 'La vérité est enfin complète.' },
      10: { text: 'On *vérifie* les faits', say: '{hero} et {companion} confrontent les messages pour éviter une conclusion hâtive.', action: 'vérifie les messages', hero: 'Comparons chaque message avant de voter.', companion: 'Bonne idée, aucune supposition.' },
      11: { text: 'Les *conséquences* arrivent', say: 'La vérité transforme les relations et oblige chacun à assumer son rôle.', action: 'assume son rôle', hero: 'Je dois accepter les conséquences.', companion: 'Tu n’es pas seul dans cette décision.' },
      12: { text: 'Une *dernière* révélation', say: 'Une dernière information confirme la vérité, mais laisse une question ouverte.', action: 'révèle une dernière information', hero: 'Il reste une zone d’ombre.', companion: 'C’est précisément pour cela qu’il faut voter.' },
      13: { text: 'À toi de *voter*', say: 'La vérité sur « {subject} » est révélée, mais le vote reste ouvert.', action: 'lance le vote du public', hero: 'La prochaine décision appartient au public.', companion: 'Pour qui votes-tu ? Explique ton choix.' }
    };
    var arc = [];
    for (var i = 0; i < CAUSAL_ARC.length; i++) arc.push(Object.assign({}, CAUSAL_ARC[i], overrides[i] || {}));
    return arc;
  }

  function verificationArc(style) {
    var arc = [];
    for (var i = 0; i < CAUSAL_ARC.length; i++) arc.push(Object.assign({}, CAUSAL_ARC[i]));
    var hooks = {
      science: '{subjectShort} : *mythe* ?',
      mythe: 'Mythe ou *réalité* ?',
      astuce: 'L’astuce *cache* un piège',
      top: 'TOP 3 : *{subjectShort}*'
    };
    var finals = {
      science: 'La *révélation* continue',
      mythe: 'La *vérité* va surprendre',
      astuce: 'À toi de *tester*',
      top: 'Le *secret* du n°1'
    };
    var overrides = [
      { text: hooks[style] || hooks.science, say: '{hero} examine {discovery} sur « {subject} » ; {companion} veut vérifier les faits.', action: 'analyse {discovery}', emotion: 'curieux' },
      { text: 'Objectif : *comprendre*', say: '{hero} doit {plan} ; {companion} propose une hypothèse.', action: 'prépare le test', emotion: 'déterminé' },
      { text: 'Une *mesure* contredit', say: '{hero} compare {evidence} et trouve une contradiction.', action: 'compare les mesures', emotion: 'surpris' },
      { text: 'Le *test* échoue', say: 'Le premier résultat ne suffit pas : {hero} doit refaire le test.', action: 'refait le test', emotion: 'inquiet' },
      { text: 'Le *temps* manque', say: '{hero} et {companion} refont une expérience rapide.', action: 'court entre les postes', emotion: 'déterminé' },
      { text: 'La *cause* change', say: 'Une variable cachée explique {discovery}.', action: 'révèle la variable cachée', emotion: 'choqué' },
      { text: 'Conclusion ou *nouveau test* ?', say: '{hero} doit choisir entre une conclusion hâtive et une nouvelle mesure.', action: 'choisit entre deux issues', emotion: 'hésitant' },
      { text: 'La *preuve* tranch', say: '{hero} présente {evidence} ; {companion} vérifie le résultat.', action: 'présente les preuves', emotion: 'déterminé' },
      { text: 'Un *doute* reste', say: 'Une nouvelle mesure nuance la conclusion.', action: 'observe le nouveau résultat', emotion: 'surpris' },
      { text: 'L’*explication* tient', say: '{evidence} soutiennent {truth}.', action: 'présente la conclusion', emotion: 'soulagé' },
      { text: 'On *revérifie*', say: '{hero} et {companion} comparent une dernière fois {evidence}.', action: 'revérifie les mesures', emotion: 'concentré' },
      { text: 'Le *résultat* est nuancé', say: '{truth} explique le résultat, sans effacer les doutes.', action: 'assume la conclusion', emotion: 'réfléchi' },
      { text: 'Une *question* reste', say: '{discovery} ouvre une nouvelle question sur {subject}.', action: 'ouvre une nouvelle question', emotion: 'intéressé' },
      { text: finals[style] || finals.science, say: 'La conclusion est prête… mais une question sur « {subject} » reste ouverte.', action: 'annonce la suite', emotion: 'surpris' }
    ];
    for (var j = 0; j < overrides.length; j++) arc[j] = Object.assign({}, arc[j], overrides[j]);
    return arc;
  }

  function causalArcFor(style, isSuite) {
    var source = style === 'serial' ? serialArc() : (style === 'science' || style === 'mythe' || style === 'astuce' || style === 'top' ? verificationArc(style) : CAUSAL_ARC);
    var arc = [];
    for (var i = 0; i < source.length; i++) arc.push(Object.assign({}, source[i]));
    if (style === 'frisson') {
      arc[3] = Object.assign({}, arc[3], {
        beat: 'voix', text: 'La *voix* appelle', say: 'Une voix appelle depuis l’autre pièce.',
        action: 'écoute dans le couloir', emotion: 'terrifié',
        hero: 'J’entends une voix qui ne devrait pas exister.', companion: 'D’où vient ce signal ? Ne bouge pas.'
      });
    }
    if (isSuite) {
      arc[0] = {
        beat: 'reprise', text: 'On reprend *là où* on s’arrêtait',
        say: '{hero} reprend exactement où l’histoire de « {subject} » s’est arrêtée.',
        action: 'reprend son chemin', emotion: 'déterminé',
        hero: 'Nous reprenons là où nous nous sommes arrêtés.', companion: 'Et cette fois, nous connaissons les risques.'
      };
    }
    var hooks = {
      histoire: '{subjectShort} : *mensonge* ?',
      top: 'TOP 3 : *{subjectShort}*',
      astuce: 'L’astuce *cache* un piège',
      mythe: 'Mythe ou *réalité* ?',
      frisson: 'Ne regarde *pas* la suite',
      science: '{subjectShort} : *découverte* ?',
      serial: '{subjectShort} : *qui trahit* ?'
    };
    var finals = {
      histoire: 'La *vérité* change tout',
      top: 'Le *secret* du n°1',
      astuce: 'À toi de *tester*',
      mythe: 'La *vérité* va surprendre',
      frisson: 'Ne lis pas le *dernier message*',
      science: 'La *révélation* continue',
      serial: 'À toi de *voter*'
    };
    if (!isSuite && hooks[style]) arc[0].text = hooks[style];
    if (finals[style]) arc[arc.length - 1].text = finals[style];
    return arc;
  }

  function fillNarrative(value, data) {
    return String(value == null ? '' : value).replace(/\{(\w+)\}/g, function (match, key) {
      return data[key] == null ? match : data[key];
    });
  }

  function causalScenes(options) {
    options = options || {};
    var continuity = options.continuity || createContinuity(options);
    var narrativeStyle = continuity.narrativeStyle || inferNarrativeStyle(continuity.topic, continuity.style);
    var total = targetScenes(options.seconds);
    var arc = causalArcFor(narrativeStyle, !!options.isSuite);
    var indices = total === 4 ? (continuity.style === 'frisson' ? [0, 3, 9, 13] : [0, 5, 9, 13]) : (total === 7 ? [0, 1, 3, 5, 7, 9, 13] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    var cast = continuityCast(continuity);
    var props = storyProps(continuity.topic, narrativeStyle);
    var fullSubject = clean(continuity.topic, 80) || 'cette situation';
    var shortSubject = limitWords(fullSubject, 5) || 'cette situation';
    var subjectWordCount = fullSubject.split(/\s+/).filter(Boolean).length;
    var data = {
      subject: subjectWordCount > 7 ? shortSubject : fullSubject,
      subjectShort: shortSubject,
      narrativeStyle: narrativeStyle,
      hero: cast[0].name,
      companion: cast[1].name
    };
    for (var propKey in props) data[propKey] = props[propKey];
    var choreography = ['danse en duo avec émotion', 'court en chorégraphie', 'tourne en danse', 'frappe une pose de danse', 'danse avec passion'];
    var scenes = [];
    for (var i = 0; i < indices.length; i++) {
      var source = arc[indices[i]];
      var beat = {};
      for (var key in source) beat[key] = fillNarrative(source[key], data);
      beat.say = beat.say.charAt(0).toUpperCase() + beat.say.slice(1);
      if ((narrativeStyle === 'histoire' || narrativeStyle === 'frisson') && beat.beat === 'twist') {
        beat.say = 'Après ' + data.planShort + ', ' + cast[1].name + ' cachait ' + data.secretShort + ' et a manipulé ' + cast[0].name + '.';
      }
      if (total === 4 && (narrativeStyle === 'histoire' || narrativeStyle === 'frisson') && beat.beat === 'resolution') {
        beat.say = data.evidence + ' prouvent la vérité ; ' + cast[0].name + ' assume les conséquences.';
      }
      if ((narrativeStyle === 'science' || narrativeStyle === 'mythe') && beat.beat === 'resolution') {
        beat.say = narrativeStyle === 'science'
          ? 'Les résultats disponibles soutiennent l’explication de « ' + data.subject + ' », à vérifier encore.'
          : 'Les preuves disponibles corrigent l’idée reçue, sans transformer une fiction en fait vérifié.';
      }
      beat.say = beat.say.charAt(0).toUpperCase() + beat.say.slice(1);
      if (beat.beat === 'hook' && !options.isSuite) {
        beat.text = limitWords(beat.text, 8);
      } else {
        beat.text = limitWords(beat.text.replace(/\*/g, ''), 7);
      }
      if (beat.beat === 'hook' && ['histoire', 'frisson', 'serial'].indexOf(narrativeStyle) !== -1) beat.action = 'court après ' + data.discovery;
      if (continuity.art === 'salade2fruit') beat.action = choreography[i % choreography.length];
      var causalLines = narrativeStyle === 'serial' ? null : causalDialogueForBeat(beat, data);
      if (causalLines) {
        beat.hero = causalLines.hero;
        beat.companion = causalLines.companion;
      }
      beat.say = limitWords(beat.say, 20);
      beat.hero = limitWords(beat.hero, 10);
      beat.companion = limitWords(beat.companion, 10);
      var scene = makeScene(beat, continuity);
      scene.dialogue = [
        { speaker: 'hero', name: cast[0].name, text: beat.hero, hero: castKey(cast[0]), gender: cast[0].gender || genderForCharacter(castKey(cast[0])) },
        { speaker: 'companion', name: cast[1].name, text: beat.companion, hero: castKey(cast[1]), gender: cast[1].gender || genderForCharacter(castKey(cast[1])) }
      ];
      scenes.push(scene);
    }
    return attachDialogue(scenes, continuity);
  }

  var REPEAT_VARIANTS = [
    { text: 'Un *indice* contredit', say: 'Le premier indice révèle une contradiction.', action: 'compare deux indices' },
    { text: 'L’*obstacle* devient réel', say: 'Le chemin se complique davantage.', action: 'recule devant un obstacle plus dangereux' },
    { text: 'La *tension* monte d’un cran', say: 'Chaque seconde compte davantage.', action: 'accélère pour comprendre' },
    { text: 'Le *mensonge* est révélé', say: 'Une version des faits ne tient pas.', action: 'découvre une contradiction' },
    { text: 'Le *choix* devient urgent', say: 'Il ne reste plus de temps pour hésiter.', action: 'choisit une issue difficile' },
    { text: 'La *révélation* change tout', say: 'La vérité oblige à agir.', action: 'affronte la vérité' },
    { text: 'L’*indice* devient une alerte', say: 'Un signe supplémentaire confirme le danger.', action: 'réagit à une alerte nouvelle' },
    { text: 'Le *secret* se rapproche', say: 'La vérité est maintenant à portée de main.', action: 'poursuit le secret' },
    { text: 'Le *temps* manque', say: 'Il faut décider immédiatement.', action: 'agit contre la montre' },
    { text: 'Le *risque* augmente', say: 'Chaque choix a un prix.', action: 'accepte un risque plus grand' },
    { text: 'La *vérité* se rapproche', say: 'Un dernier indice change la donne.', action: 'découvre le dernier indice' },
    { text: 'Le *climax* arrive', say: 'Tout va basculer dans les prochaines secondes.', action: 'affronte le climax' }
  ];
  function variantForBeat(beat, occurrence) {
    var variant = REPEAT_VARIANTS[(occurrence - 1) % REPEAT_VARIANTS.length];
    return { text: variant.text, say: variant.say, beat: beat.beat, emotion: beat.emotion, action: variant.action };
  }
  function fallbackScenes(options) {
    return causalScenes(options);
  }

  function caption(topic, style, title) {
    var subject = clean(topic || title, 80) || 'cette histoire incroyable';
    var hooks = {
      histoire: 'Qui ment dans cette histoire ? ',
      top: 'Le numéro 1 va te surprendre : ',
      astuce: 'À tester avant de conclure : ',
      mythe: 'Mythe ou réalité : ',
      frisson: 'Tu oserais rester jusqu’au bout ? ',
      science: 'Ce résultat change tout : ',
      serial: 'Qui va trahir ? Vote : '
    };
    var questions = {
      histoire: 'Qui est ton suspect ? Commente !',
      top: 'Tu mets quel numéro en premier ? Commente !',
      astuce: 'Tu vas tester ? Dis-le en commentaire !',
      mythe: 'Tu tranches ? Donne ton verdict !',
      frisson: 'Tu restes ou tu testes ? Commente !',
      science: 'Tu es d’accord ? Explique pourquoi !',
      serial: 'Pour qui votes-tu ? Explique ton choix !'
    };
    return clean((hooks[style] || hooks.histoire) + subject + ' 👀 ' + (questions[style] || questions.histoire), 200);
  }

  function titleOptions(topic, style, title) {
    var subject = short(topic || title, 48) || 'cette histoire';
    var options = {
      histoire: [
        subject + ' : qui ment ?',
        'La vérité sur ' + subject + ' va te surprendre',
        subject + ' : ne reste pas sans répondre'
      ],
      top: [
        'TOP 3 : ' + subject + ' — ne rate pas le n°1',
        subject + ' : 3 points à connaître',
        'Le n°1 de ' + subject + ' va te surprendre'
      ],
      astuce: [
        subject + ' : l’astuce simple à tester',
        'Essaie cette astuce : ' + subject,
        subject + ' : le réglage qui change tout'
      ],
      mythe: [
        subject + ' : mythe ou réalité ?',
        'Vérifions ensemble : ' + subject,
        subject + ' : ce qu’il faut vraiment savoir'
      ],
      frisson: [
        subject + ' : ne regarde pas la suite…',
        'Une voix appelle : ' + subject,
        subject + ' — qui est derrière la porte ?'
      ],
      science: [
        subject + ' : ce qu’il faut comprendre',
        subject + ' : mythe ou fait scientifique ?',
        'Science : ' + subject + ' expliqué simplement'
      ],
      serial: [
        'Qui va trahir dans ' + subject + ' ?',
        'Le secret de ' + subject + ' va diviser le groupe',
        'À toi de voter : qui est le traître ?'
      ]
    };
    var source = options[style] || options.histoire;
    var seen = {};
    var out = [];
    for (var i = 0; i < source.length && out.length < 3; i++) {
      var value = clean(source[i], 90);
      if (value && !seen[value]) { seen[value] = true; out.push(value); }
    }
    return out;
  }

  function hashtags(topic, style, extra) {
    var tags = [];
    var seen = {};
    function add(tag) {
      var value = clean(tag, 40).replace(/\s+/g, '');
      if (!value) return;
      if (value.charAt(0) !== '#') value = '#' + value;
      value = '#' + norm(value.slice(1)).replace(/[^a-z0-9_]/g, '');
      if (value.length < 2 || seen[value]) return;
      seen[value] = true;
      tags.push(value);
    }
    var words = norm(topic).split(/[^a-z0-9]+/).filter(function (word) { return word.length > 2 && !STOP_WORDS[word]; });
    for (var i = 0; i < words.length && tags.length < 2; i++) add(words[i]);
    add(STYLE_TAGS[style] || '#videos');
    add('#capcut');
    add('#fyp');
    add('#pourtoi');
    if (Array.isArray(extra)) for (var j = 0; j < extra.length && tags.length < 7; j++) add(extra[j]);
    return tags;
  }

  function localStory(options) {
    options = options || {};
    var continuity = createContinuity(options);
    var narrativeStyle = continuity.narrativeStyle || inferNarrativeStyle(continuity.topic, continuity.style);
    var scenes = fallbackScenes({ continuity: continuity, seconds: options.seconds, isSuite: options.isSuite });
    return {
      title: continuity.title,
      titleOptions: titleOptions(continuity.topic, narrativeStyle, continuity.title),
      topic: continuity.topic,
      style: continuity.style,
      narrativeStyle: narrativeStyle,
      seconds: Number(options.seconds) || 30,
      art: continuity.art,
      character: continuity.character,
      hero: continuity.hero || options.hero || 'akira',
      cast: continuity.cast,
      setting: continuity.setting,
      scenes: scenes,
      sceneDurations: sceneDurations(options.seconds),
      caption: caption(continuity.topic, narrativeStyle, continuity.title),
      hashtags: hashtags(continuity.topic, narrativeStyle),
      continuity: continuity,
      local: true
    };
  }

  function sceneKey(value) {
    return norm(value).replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function sceneTokens(value) {
    var words = sceneKey(value).split(/[^a-z0-9]+/).filter(function (word) {
      return word.length > 2 && !STOP_WORDS[word];
    });
    return words;
  }

  function isDuplicateScene(a, b) {
    if (!a || !b) return false;
    var aText = sceneKey(a.text);
    var bText = sceneKey(b.text);
    if (aText && aText === bText) return true;
    var aSay = sceneKey(a.say);
    var bSay = sceneKey(b.say);
    if (aSay && aSay === bSay) return true;
    if (a.beat === 'hook' || b.beat === 'hook') return false;
    var aTextTokens = sceneTokens(a.text);
    var bTextTokens = sceneTokens(b.text);
    if (aTextTokens.length >= 2 && bTextTokens.length >= 2) {
      var textSet = {};
      for (var t = 0; t < bTextTokens.length; t++) textSet[bTextTokens[t]] = true;
      var textIntersection = 0;
      var seenText = {};
      for (var t2 = 0; t2 < aTextTokens.length; t2++) {
        if (!seenText[aTextTokens[t2]]) {
          seenText[aTextTokens[t2]] = true;
          if (textSet[aTextTokens[t2]]) textIntersection++;
        }
      }
      if (textIntersection >= 2 && textIntersection / Math.max(1, Math.min(aTextTokens.length, bTextTokens.length)) >= 0.75) return true;
    }
    var aTokens = sceneTokens(String(a.text || '') + ' ' + String(a.say || ''));
    var bTokens = sceneTokens(String(b.text || '') + ' ' + String(b.say || ''));
    if (aTokens.length < 3 || bTokens.length < 3) return false;
    var bSet = {};
    for (var i = 0; i < bTokens.length; i++) bSet[bTokens[i]] = true;
    var intersection = 0;
    var aSet = {};
    for (var j = 0; j < aTokens.length; j++) {
      if (!aSet[aTokens[j]]) {
        aSet[aTokens[j]] = true;
        if (bSet[aTokens[j]]) intersection++;
      }
    }
    if (!intersection) return false;
    var union = aTokens.length + bTokens.length - intersection;
    var jaccard = intersection / Math.max(1, union);
    var containment = intersection / Math.max(1, Math.min(aTokens.length, bTokens.length));
    return jaccard >= 0.72 || (containment >= 0.8 && intersection >= 3);
  }

  function duplicateInScenes(candidate, scenes) {
    for (var i = 0; i < scenes.length; i++) {
      if (isDuplicateScene(candidate, scenes[i])) return true;
    }
    return false;
  }

  function hasRepeatedScenes(parsed) {
    var source = parsed && Array.isArray(parsed.scenes) ? parsed.scenes : [];
    var scenes = [];
    for (var i = 0; i < source.length; i++) {
      var sc = source[i] || {};
      if (!clean(sc.text) || !clean(sc.say)) continue;
      if (duplicateInScenes(sc, scenes)) return true;
      scenes.push(sc);
    }
    return false;
  }

  function isGenericStoryNarration(value) {
    var text = norm(value);
    return isGenericNarration(text) || /a trouve la verite|a doit prouver|connaissait le secret|le plan est bloque|le plan est impossible|je cours apres la preuve|je dis toute la verite|les indices expliquent enfin|la suite va te surprendre|un mensonge apparait|la trahison est reveal|le temps manque|la verite explose|les faits sont enfin coherents/.test(text);
  }

  function sceneMatchesNarrative(scene, fallback, sourceLength) {
    if (!scene || !fallback) return false;
    if (sourceLength > 1 && !clean(scene.beat)) return false;
    if (scene.beat && norm(scene.beat) !== norm(fallback.beat)) return false;
    return !isGenericStoryNarration(scene.say);
  }

  function completeScenes(parsed, options) {
    options = options || {};
    var continuity = options.continuity || createContinuity(options);
    var fallback = fallbackScenes({ continuity: continuity, seconds: options.seconds, isSuite: options.isSuite });
    var source = parsed && Array.isArray(parsed.scenes) ? parsed.scenes : [];
    var total = targetScenes(options.seconds);
    var scenes = [];
    for (var i = 0; i < total; i++) {
      var sc = source[i] || {};
      var text = clean(sc.text);
      var say = clean(sc.say);
      var candidate = null;
      if (text && say && sceneMatchesNarrative(sc, fallback[i], source.length)) {
        candidate = {
          text: limitWords(text, 8),
          say: limitWords(say, 20),
          img: clean(sc.img, 500) || fallback[i].img,
          beat: clean(sc.beat, 40) || fallback[i].beat,
          emotion: clean(sc.emotion, 30) || fallback[i].emotion,
          action: clean(sc.action, 60) || fallback[i].action,
          setting: continuity.setting,
          delivery: sc.delivery || fallback[i].delivery,
          dialogue: sc.dialogue
        };
        if (sc.cause) candidate.cause = clean(sc.cause, 180);
        if (sc.consequence) candidate.consequence = clean(sc.consequence, 180);
        if (duplicateInScenes(candidate, scenes)) candidate = null;
      }
      if (!candidate) {
        candidate = fallback[i];
        if (duplicateInScenes(candidate, scenes)) {
          for (var f = 0; f < fallback.length; f++) {
            if (f === 0 && i !== 0) continue;
            if (f === fallback.length - 1 && i !== total - 1) continue;
            if (!duplicateInScenes(fallback[f], scenes)) {
              candidate = fallback[f];
              break;
            }
          }
        }
        if (duplicateInScenes(candidate, scenes)) {
          if (i === total - 1) {
            candidate = makeScene({
              text: 'La *suite* commence',
              say: 'Le conflit est résolu, mais une nouvelle question arrive.',
              beat: 'cliffhanger',
              emotion: 'surpris',
              action: 'annonce la suite'
            }, continuity);
          } else {
            for (var v = 1; v <= REPEAT_VARIANTS.length * 2; v++) {
              var varied = makeScene(variantForBeat(fallback[i], v), continuity);
              if (!duplicateInScenes(varied, scenes)) {
                candidate = varied;
                break;
              }
            }
          }
        }
        if (duplicateInScenes(candidate, scenes)) {
          candidate = makeScene({
            text: 'ÉTAPE ' + (i + 1) + ' : *nouveau détail*',
            say: 'Information numéro ' + (i + 1) + ' : une nouvelle donnée fait avancer l’histoire.',
            beat: fallback[i].beat,
            emotion: fallback[i].emotion,
            action: 'découvre un détail nouveau'
          }, continuity);
        }
      }
      scenes.push(candidate);
    }
    return attachDialogue(scenes, continuity);
  }

  function repairProject(project) {
    if (!project || !Array.isArray(project.scenes)) return project;
    var savedContinuity = project.continuity && typeof project.continuity === 'object' && !Array.isArray(project.continuity) ? project.continuity : {};
    var continuity = Object.assign({}, createContinuity(project), savedContinuity);
    if (!continuity.narrativeStyle) continuity.narrativeStyle = inferNarrativeStyle(continuity.topic, continuity.style);
    continuity.cast = normalizeCast(project.cast || savedContinuity.cast, castForHero(continuity.hero));
    project.cast = continuity.cast;
    project.continuity = continuity;
    for (var i = 0; i < project.scenes.length; i++) {
      var scene = project.scenes[i];
      if (!scene || typeof scene !== 'object' || Array.isArray(scene)) project.scenes[i] = {};
    }
    attachDialogue(project.scenes, continuity);
    return project;
  }

  function seed(value) {
    var str = String(value || 'prism');
    var hash = 0;
    for (var i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) % 1000000007;
    return hash + 1;
  }

  var api = {
    targetScenes: targetScenes,
    sceneDurations: sceneDurations,
    inferSetting: inferSetting,
    inferNarrativeStyle: inferNarrativeStyle,
    createContinuity: createContinuity,
    castForHero: castForHero,
    normalizeCast: normalizeCast,
    genderForCharacter: genderForCharacter,
    normalizeDialogue: normalizeDialogue,
    attachDialogue: attachDialogue,
    repairProject: repairProject,
    fallbackScenes: fallbackScenes,
    completeScenes: completeScenes,
    isDuplicateScene: isDuplicateScene,
    hasRepeatedScenes: hasRepeatedScenes,
    localStory: localStory,
    caption: caption,
    titleOptions: titleOptions,
    hashtags: hashtags,
    seed: seed
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismVideoStory = api;
})(typeof window !== 'undefined' ? window : globalThis);
