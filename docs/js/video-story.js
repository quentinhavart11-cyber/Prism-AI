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

  function castForHero(key) {
    var primary = HERO_CAST[key] || HERO_CAST.akira;
    var shadowIndex = SHADOW_ORDER.indexOf(key);
    var secondary = shadowIndex !== -1 ? HERO_CAST[SHADOW_ORDER[(shadowIndex + 1) % SHADOW_ORDER.length]] : (key === 'heros' || key === 'garcon' || key === 'akira' ? HERO_CAST.heroine : HERO_CAST.heros);
    return [
      { speaker: 'hero', name: primary.name, hero: primary.key },
      { speaker: 'companion', name: secondary.name, hero: secondary.key }
    ];
  }

  function continuityCast(continuity) {
    if (continuity && Array.isArray(continuity.cast) && continuity.cast.length >= 2) return continuity.cast;
    return castForHero(continuity && continuity.hero);
  }

  function normalizeDialogue(value, continuity) {
    var cast = continuityCast(continuity);
    var source = Array.isArray(value) ? value : [];
    var out = [];
    for (var i = 0; i < source.length && out.length < 3; i++) {
      var item = source[i] || {};
      var text = clean(typeof item === 'string' ? item : (item.text || item.say || item.line), 180);
      if (!text) continue;
      var speaker = item.speaker === 'companion' || item.speaker === 'second' || item.name === cast[1].name ? 'companion' : 'hero';
      var actor = speaker === 'companion' ? cast[1] : cast[0];
      out.push({ speaker: speaker, name: actor.name, text: text });
    }
    return out;
  }

  function dialogueReaction(scene, continuity, index) {
    var text = norm(((scene && scene.text) || '') + ' ' + ((scene && scene.say) || '') + ' ' + ((scene && scene.action) || ''));
    var contexts = [
      { words: ['secret', 'trahison', 'trahir', 'alliance', 'amour', 'couple', 'vote'], lines: ['Pour qui votes-tu ?', 'Ce secret change nos plans.'] },
      { words: ['voix', 'bruit', 'porte', 'ombre', 'foret', 'nuit'], lines: ['D’où vient ce signal ? Ne bouge pas.', 'J’entends la même chose que toi.'] },
      { words: ['combat', 'bagarre', 'frappe', 'affronte', 'danger'], lines: ['On fuit ou on affronte ?', 'Garde tes distances, je vérifie.'] },
      { words: ['danse', 'musique', 'choregraphie'], lines: ['Tu danses ou tu me demandes de danser ?', 'Le beat change, suis-moi.'] },
      { words: ['indice', 'preuve', 'trace', 'examine', 'decouvre'], lines: ['Montre-moi ce que tu as trouvé.', 'Cette preuve contredit notre première idée.'] },
      { words: ['choix', 'decide', 'fuir'], lines: ['Tu choisis quoi ?', 'On n’a plus le temps d’hésiter.'] }
    ];
    for (var i = 0; i < contexts.length; i++) {
      if (has(text, contexts[i].words)) return contexts[i].lines[index % contexts[i].lines.length];
    }
    if (scene && scene.beat === 'hook') {
      if (continuity && continuity.style === 'frisson') return 'Tu entends ça aussi ?';
      if (continuity && continuity.style === 'top') return 'Tu es d’accord avec ce classement ?';
      return 'On vérifie ça ensemble.';
    }
    if (scene && scene.beat === 'cliffhanger') return 'Qu’est-ce qui arrive après ?';
    return index % 2 ? 'Dis-moi ce que tu vois.' : 'On avance ensemble ?';
  }

  function dialogueForScene(scene, continuity, index) {
    var existing = normalizeDialogue(scene && scene.dialogue, continuity);
    if (existing.length) return existing;
    var cast = continuityCast(continuity);
    return [
      { speaker: 'hero', name: cast[0].name, text: clean(scene && scene.say, 180) || 'Alors, qu’est-ce qui se passe ?' },
      { speaker: 'companion', name: cast[1].name, text: dialogueReaction(scene, continuity, index) }
    ];
  }

  function attachDialogue(scenes, continuity) {
    var list = Array.isArray(scenes) ? scenes : [];
    for (var i = 0; i < list.length; i++) {
      if (list[i]) list[i].dialogue = dialogueForScene(list[i], continuity, i);
    }
    return list;
  }

  var BEATS = {
    histoire: [
      { text: 'Le premier *indice*', say: 'Je remarque un détail bizarre dans cette affaire.', beat: 'indice', emotion: 'curieux', action: 'examine un objet' },
      { text: 'Ça se *complique*', say: 'Puis un obstacle apparaît sans prévenir.', beat: 'obstacle', emotion: 'inquiet', action: 'recule brusquement' },
      { text: 'Le piège se *referme*', say: 'Je cours contre la montre pour comprendre.', beat: 'escalade', emotion: 'déterminé', action: 'court vers la sortie' },
      { text: 'Le *twist* change tout', say: 'Mais la vérité change tout : je ne suis pas seul.', beat: 'twist', emotion: 'choqué', action: 'se retourne brusquement' },
      { text: 'Je dois *choisir*', say: 'Je dois choisir entre ma sécurité et la vérité.', beat: 'choix', emotion: 'hésitant', action: 'hésite entre deux issues' },
      { text: 'La vérité se *révèle*', say: 'Enfin, je compris ce qui se cachait vraiment.', beat: 'révélation', emotion: 'soulagé', action: 'ouvre une boîte' }
    ],
    top: [
      { text: 'Le numéro *3* arrive', say: 'Commençons par le numéro trois de ce classement.', beat: 'numéro 3', emotion: 'curieux', action: 'présente un objet' },
      { text: 'Le numéro *2* est plus fou', say: 'Le numéro deux va encore te surprendre.', beat: 'numéro 2', emotion: 'surpris', action: 'montre un résultat' },
      { text: 'Le record est *battu*', say: 'Puis vient un record difficile à croire.', beat: 'record', emotion: 'excité', action: 'lève les bras' },
      { text: 'Le numéro *1* change tout', say: 'Et le numéro un renverse tout le classement.', beat: 'numéro 1', emotion: 'choqué', action: 'recule devant la révélation' },
      { text: 'La raison est *incroyable*', say: 'Derrière ce chiffre, il y a une explication surprenante.', beat: 'explication', emotion: 'intéressé', action: 'examine une preuve' },
      { text: 'Le classement est *fini*', say: 'Mais une dernière donnée pourrait le contredire.', beat: 'dernière donnée', emotion: 'douteux', action: 'regarde une nouvelle preuve' }
    ],
    astuce: [
      { text: 'Étape *1* : observe', say: 'Je commence par observer le problème de près.', beat: 'observation', emotion: 'concentré', action: 'examine la situation' },
      { text: 'Étape *2* : teste', say: 'Je teste ensuite la méthode en quelques secondes.', beat: 'test', emotion: 'concentré', action: 'teste une méthode' },
      { text: 'Le résultat est *immédiat*', say: 'Le résultat apparaît presque immédiatement.', beat: 'résultat', emotion: 'souriant', action: 'montre le résultat' },
      { text: 'Le secret est *simple*', say: 'Le secret tient à un petit détail.', beat: 'secret', emotion: 'complice', action: 'montre un détail' },
      { text: 'Le détail qui *change* tout', say: 'Un petit détail explique le résultat.', beat: 'détail final', emotion: 'complice', action: 'montre le détail final' },
      { text: 'Le résultat te *surprendra*', say: 'Le résultat devrait te surprendre.', beat: 'résultat final', emotion: 'souriant', action: 'présente le résultat final' }
    ],
    mythe: [
      { text: 'Le mythe est *partout*', say: 'Je pars de cette idée reçue très répandue.', beat: 'mythe', emotion: 'curieux', action: 'examine l’idée reçue' },
      { text: 'La preuve *contredit*', say: 'Mais une preuve contredit cette croyance.', beat: 'preuve', emotion: 'surpris', action: 'montre une preuve' },
      { text: 'La réalité est *autre*', say: 'La réalité est finalement très différente.', beat: 'réalité', emotion: 'choqué', action: 'regarde la révélation' },
      { text: 'Le *twist* arrive', say: 'Et la véritable explication change tout.', beat: 'twist', emotion: 'choqué', action: 'se retourne brusquement' },
      { text: 'Les experts se *trompent*', say: 'Même les experts peuvent se tromper.', beat: 'experts', emotion: 'intéressé', action: 'consulte un document' },
      { text: 'La vérité fait *buzz*', say: 'Cette vérité pourrait bien faire discuter.', beat: 'vérité', emotion: 'enthousiaste', action: 'présente la conclusion' }
    ],
    frisson: [
      { text: 'Un bruit dans le *noir*', say: 'J’entends un bruit qui ne devrait pas exister.', beat: 'bruit', emotion: 'inquiet', action: 'écoute dans le couloir' },
      { text: 'Une porte s’ouvre', say: 'Puis une porte s’ouvre toute seule.', beat: 'porte', emotion: 'peur', action: 'recule devant la porte' },
      { text: 'Quelque chose *bouge*', say: 'Quelque chose bouge dans l’obscurité.', beat: 'ombre', emotion: 'peur', action: 'regarde dans le noir' },
      { text: 'La *voix* appelle', say: 'Une voix appelle depuis l’autre pièce.', beat: 'voix', emotion: 'terrifié', action: 'se cache derrière un meuble' },
      { text: 'La preuve est *là*', say: 'Mais une trace semble prouver ma présence.', beat: 'trace', emotion: 'douteux', action: 'examine une trace' },
      { text: 'Le dernier *message*', say: 'Le dernier message ne doit jamais être lu.', beat: 'message', emotion: 'terrifié', action: 'lit un message' }
    ],
    science: [
      { text: 'Un fait *surprenant*', say: 'Je pars d’une idée scientifique surprenante.', beat: 'fait', emotion: 'curieux', action: 'examine une expérience' },
      { text: 'L’expérience *change*', say: 'Une expérience vient de modifier mes certitudes.', beat: 'expérience', emotion: 'surpris', action: 'observe une expérience' },
      { text: 'La question *change* tout', say: 'Le résultat soulève une question inattendue.', beat: 'question', emotion: 'intéressé', action: 'note un résultat' },
      { text: 'La *réalité* diffère', say: 'La réalité diffère de ce que l’on imagine.', beat: 'réalité', emotion: 'choqué', action: 'regarde un résultat' },
      { text: 'La preuve *confirme*', say: 'Une preuve vient confirmer cette piste.', beat: 'preuve', emotion: 'soulagé', action: 'vérifie une preuve' },
      { text: 'La science *continue*', say: 'La science continue d’ouvrir de nouvelles questions.', beat: 'suite', emotion: 'enthousiaste', action: 'présente une conclusion' }
    ],
    serial: [
      { text: 'Un *secret* émerge', say: 'Un message révèle une relation cachée entre deux participants.', beat: 'secret', emotion: 'choqué', action: 'lit un message secret' },
      { text: 'Une *alliance* se fissure', say: 'Une promesse est rompue et les participants doivent choisir leur camp.', beat: 'alliance', emotion: 'inquiet', action: 'recule devant la trahison' },
      { text: 'Une *trahison* est révélée', say: 'Le secret devient public et bouleverse toutes les alliances.', beat: 'trahison', emotion: 'colère', action: 'affronte la trahison' },
      { text: 'Le *couple* vacille', say: 'Une confession oblige chacun à revoir ses sentiments.', beat: 'couple', emotion: 'hésitant', action: 'choisit entre amour et secret' },
      { text: 'Le *vote* décide', say: 'Les spectateurs doivent choisir qui reste dans l’aventure.', beat: 'vote', emotion: 'surpris', action: 'présente le vote du public' },
      { text: 'La *vérité* explose', say: 'La dernière révélation change le résultat du vote.', beat: 'révélation', emotion: 'choqué', action: 'révèle la vérité' }
    ]
  };
  var SUITE_BEATS = [
    { text: 'On reprend *là où* on s’arrêtait', say: 'On reprend exactement là où l’histoire s’est arrêtée.', beat: 'reprise', emotion: 'déterminé', action: 'reprend son chemin' },
    { text: 'Le piège se *referme*', say: 'Le piège se referme petit à petit.', beat: 'escalade', emotion: 'inquiet', action: 'court pour échapper au piège' },
    { text: 'Le vrai *ennemi* apparaît', say: 'Le vrai adversaire apparaît enfin.', beat: 'adversaire', emotion: 'colère', action: 'affronte l’adversaire' },
    { text: 'Le *choix* est difficile', say: 'Maintenant, il n’y a plus le droit à l’erreur.', beat: 'choix', emotion: 'hésitant', action: 'choisit une issue' },
    { text: 'Tout est *réuni*', say: 'Tout est réuni pour un final incroyable.', beat: 'final', emotion: 'déterminé', action: 'avance vers la révélation' },
    { text: 'La vérité se *révèle*', say: 'La vérité sur la première partie est enfin révélée.', beat: 'révélation', emotion: 'choqué', action: 'découvre la vérité' }
  ];

  function clean(value, max) {
    var out = String(value == null ? '' : value).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (max && out.length > max) out = out.slice(0, max - 1).trim() + '…';
    return out;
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
    return seconds === 15 ? 4 : (seconds === 60 ? 14 : 7);
  }

  function sceneDurations(seconds) {
    var count = targetScenes(seconds);
    var total = Math.max(1000, (Number(seconds) || 30) * 1000);
    var hook = Math.min(1800, Math.round(total * 0.12));
    var remaining = total - hook;
    var base = Math.floor(remaining / (count - 1));
    var durations = [hook];
    for (var i = 1; i < count; i++) durations.push(i === count - 1 ? remaining - base * (count - 2) : base);
    return durations;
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
    var cast = Array.isArray(options.cast) ? options.cast : (Array.isArray(previous.cast) ? previous.cast : castForHero(hero));
    return {
      topic: topic,
      style: style,
      title: title,
      character: character,
      hero: hero,
      cast: cast,
      setting: setting,
      art: art,
      visualAnchors: 'même visage, même tenue, mêmes accessoires, même décor, même lumière et même palette'
    };
  }

  function hookFor(topic, style) {
    var subject = short(topic, 32) || 'cette histoire incroyable';
    if (style === 'top') return { text: 'TOP 3 : *' + subject.toUpperCase() + '*', say: 'Voici le classement qui va te surprendre.', beat: 'hook', emotion: 'excité', action: 'présente le classement' };
    if (style === 'astuce') return { text: 'L’astuce que *personne* n’utilise', say: 'Je teste une méthode simple sur ce sujet.', beat: 'hook', emotion: 'complice', action: 'montre la méthode' };
    if (style === 'mythe') return { text: 'Tout le monde croit cela… et c’est *faux*', say: 'Je vérifie cette idée reçue : ' + subject + '.', beat: 'hook', emotion: 'surpris', action: 'examine l’idée reçue' };
    if (style === 'frisson') return { text: 'Ne regarde *pas* la suite', say: 'Une voix appelle depuis l’autre pièce. ' + subject + ' change tout.', beat: 'hook', emotion: 'inquiet', action: 'écoute dans le noir' };
    if (style === 'science') return { text: 'La science cache *ce secret*', say: 'J’explore une idée surprenante : ' + subject + '.', beat: 'hook', emotion: 'curieux', action: 'examine une expérience' };
    if (style === 'serial') return { text: '*Nouveau* : qui va trahir ?', say: 'Dans ce drame sériel, ' + subject + ' cache un secret qui va diviser le groupe.', beat: 'hook', emotion: 'surpris', action: 'découvre le secret du groupe' };
    return { text: subject.toUpperCase() + ' ?', say: 'Et si « ' + subject + ' » cachait quelque chose d’incroyable ?', beat: 'hook', emotion: 'curieux', action: 'découvre la situation' };
  }

  function finalFor(style, resolved) {
    var resolvedSay = {
      top: 'Le classement est confirmé, mais une donnée change tout. Tu restes ?',
      astuce: 'La méthode fonctionne, mais un dernier détail compte. Tu restes ?',
      mythe: 'Le mythe est déboulonné, mais une exception arrive. Tu restes ?',
      frisson: 'Le danger est compris, mais le dernier message arrive. Tu restes ?',
      science: 'La conclusion est confirmée, mais une découverte change tout. Tu restes ?',
      histoire: 'Le mystère est résolu, mais une nouvelle question arrive. Tu restes ?'
    };
    if (style === 'top') return { text: 'Le *secret* du numéro 1', say: resolved ? resolvedSay.top : 'La prochaine révélation va contredire tout le classement.', beat: 'cliffhanger', emotion: 'excité', action: 'révèle un secret' };
    if (style === 'astuce') return { text: 'À toi de *tester* maintenant', say: resolved ? resolvedSay.astuce : 'Teste la méthode et dis-moi ce que tu as trouvé.', beat: 'cliffhanger', emotion: 'enthousiaste', action: 'invite à participer' };
    if (style === 'mythe') return { text: 'La vérité va te *surprendre*', say: resolved ? resolvedSay.mythe : 'La prochaine révélation change tout. Tu restes ?', beat: 'cliffhanger', emotion: 'intéressé', action: 'annonce la suite' };
    if (style === 'frisson') return { text: 'Ne lis pas le *dernier message*', say: resolved ? resolvedSay.frisson : 'La prochaine scène va te glacer. Tu restes ?', beat: 'cliffhanger', emotion: 'terrifié', action: 'montre un message' };
    if (style === 'science') return { text: 'La *révélation* continue', say: resolved ? resolvedSay.science : 'La prochaine découverte pourrait tout changer.', beat: 'cliffhanger', emotion: 'curieux', action: 'annonce la suite' };
    if (style === 'serial') return { text: 'À toi de *voter*', say: resolved ? 'Le vote est lancé : qui restes-tu dans l’aventure ?' : 'Une dernière trahison va changer le vote. Tu restes pour la suite ?', beat: 'cliffhanger', emotion: 'surpris', action: 'invite les spectateurs à voter' };
    return { text: 'La suite est *encore plus folle*', say: resolved ? resolvedSay.histoire : 'La prochaine révélation va tout changer. Tu restes pour la suite ?', beat: 'cliffhanger', emotion: 'surpris', action: 'annonce la suite' };
  }

  function resolutionFor(style) {
    if (style === 'top') return { text: 'Le *classement* est clair', say: 'La raison du résultat est enfin comprise.', beat: 'resolution', emotion: 'soulagé', action: 'présente la conclusion' };
    if (style === 'astuce') return { text: 'L’astuce *fonctionne*', say: 'Le test est concluant et le problème est résolu.', beat: 'resolution', emotion: 'souriant', action: 'montre le résultat' };
    if (style === 'mythe') return { text: 'Le mythe est *déboulonné*', say: 'La preuve corrige enfin l’idée reçue.', beat: 'resolution', emotion: 'soulagé', action: 'présente la preuve' };
    if (style === 'frisson') return { text: 'Le mystère est *résolu*', say: 'La voix vient d’un enregistrement et le danger est compris.', beat: 'resolution', emotion: 'soulagé', action: 'comprend la vérité' };
    if (style === 'science') return { text: 'La *conclusion* est claire', say: 'Les résultats confirment enfin l’explication.', beat: 'resolution', emotion: 'soulagé', action: 'présente la conclusion' };
    if (style === 'serial') return { text: 'Le *vote* est ouvert', say: 'La vérité est révélée et les spectateurs doivent choisir qui reste.', beat: 'resolution', emotion: 'surpris', action: 'lance le vote du public' };
    return { text: 'Le *conflit* est résolu', say: 'Les faits s’expliquent enfin et le héros connaît la suite à donner.', beat: 'resolution', emotion: 'soulagé', action: 'comprend la vérité' };
  }

  function arcSequence(style, isSuite) {
    var pool = isSuite ? SUITE_BEATS : (BEATS[style] || BEATS.histoire);
    return [
      pool[0],
      pool[1] || pool[0],
      pool[2] || pool[1] || pool[0],
      pool[1] || pool[0],
      pool[2] || pool[1] || pool[0],
      pool[0],
      pool[1] || pool[0],
      pool[3] || pool[0],
      pool[4] || pool[0],
      pool[5] || pool[0],
      resolutionFor(style),
      { text: 'La *vérification* finale', say: 'Une dernière vérification confirme la résolution.', beat: 'verification', emotion: 'soulagé', action: 'vérifie la conclusion' }
    ];
  }

  function beatAt(index, total, style, isSuite) {
    if (index === 0) return isSuite ? SUITE_BEATS[0] : hookFor('', style);
    if (index === total - 1) return finalFor(style, total === 4);
    var sequence = arcSequence(style, isSuite);
    if (total === 4) return sequence[index === 1 ? 0 : 7];
    if (total === 7) return sequence[[0, 1, 7, 8, 10][index - 1]];
    return sequence[index - 1];
  }

  function topicSay(beat, continuity, index, total) {
    var cast = continuityCast(continuity);
    var hero = cast[0].name;
    var companion = cast[1].name;
    var subject = clean(continuity.topic, 60) || 'cette situation';
    var key = beat && beat.beat ? beat.beat : 'default';
    var lines = {
      hook: subject + ' : ' + hero + ' veut comprendre ce qui se passe vraiment.',
      setup: hero + ' examine les éléments disponibles, sans conclusion trop rapide.',
      indice: 'Un détail nouveau contredit la première explication.',
      obstacle: companion + ' signale un obstacle : il faut une nouvelle preuve avant d’agir.',
      escalade: hero + ' doit agir vite pour éviter que la situation empire.',
      twist: 'Une révélation change la donne : ' + companion + ' avait raison de poser la question.',
      choix: hero + ' doit choisir entre fuir et affronter le danger.',
      resolution: 'Les éléments disponibles permettent enfin d’expliquer la situation.',
      verification: 'Une dernière vérification confirme la résolution avant la suite.',
      cliffhanger: 'La situation est comprise, mais ' + subject + ' ouvre une nouvelle question.',
      default: 'Une information nouvelle fait avancer ' + hero + ' et ' + companion + '.'
    };
    var original = beat && beat.say ? beat.say : '';
    var line = original || lines[key] || lines.default;
    if (!original && continuity.style === 'top' && key === 'hook') line = 'Voici les éléments à comparer pour ' + subject + '.';
    if (!original && continuity.style === 'astuce' && key === 'resolution') line = 'Le test est terminé et le résultat doit être vérifié avant de conclure.';
    if (!original && continuity.style === 'mythe' && key === 'resolution') line = 'La preuve disponible corrige l’idée reçue, sans inventer de certitude.';
    if (!original && continuity.style === 'science' && key === 'resolution') line = 'Les résultats disponibles soutiennent une explication, à vérifier encore.';
    if (!original && lines[key] && beat && beat.text && key !== 'hook' && key !== 'cliffhanger') line = short(beat.text, 42) + ' : ' + line;
    return clean(line, 220);
  }

  function storyBeat(beat, continuity) {
    var cast = continuityCast(continuity);
    var hero = cast[0].name;
    var companion = cast[1].name;
    var subject = clean(continuity.topic, 60) || 'cette situation';
    var style = continuity.style || 'histoire';
    var evidence = style === 'science' ? 'résultats de l’expérience' : (style === 'mythe' ? 'preuves disponibles' : (style === 'top' ? 'éléments vérifiables' : (style === 'astuce' ? 'résultats du test' : 'éléments disponibles')));
    var key = norm(beat && beat.beat);
    var beats = {
      hook: { text: subject.toUpperCase() + ' ?', say: subject + ' : ' + hero + ' découvre une anomalie et veut en comprendre la cause.', action: 'découvre une anomalie', emotion: 'curieux' },
      setup: { text: 'Objectif : *comprendre*', say: hero + ' veut vérifier les éléments disponibles, avec ' + companion + '.', action: 'examine les preuves', emotion: 'déterminé' },
      indice: { text: 'Un *indice* contredit', say: 'Un indice nouveau contredit la première explication.', action: 'compare deux indices', emotion: 'surpris' },
      obstacle: { text: 'Le *piège* se referme', say: companion + ' signale un danger : il faut une nouvelle preuve avant d’avancer.', action: 'recule devant le danger', emotion: 'inquiet' },
      escalade: { text: 'Le *temps* manque', say: hero + ' doit agir vite pour éviter que la situation empire.', action: 'court contre la montre', emotion: 'déterminé' },
      twist: { text: 'Le *mensonge* est révélé', say: 'Une révélation change la donne : ' + companion + ' avait raison de poser la question.', action: 'découvre la vérité', emotion: 'choqué' },
      choix: { text: 'Il faut *choisir*', say: hero + ' doit choisir entre fuir et affronter le danger pour comprendre « ' + subject + ' ».', action: 'choisit une issue difficile', emotion: 'hésitant' },
      revelation: { text: 'Une *révélation* change tout', say: 'Une information nouvelle oblige ' + hero + ' à reconsidérer son plan.', action: 'reconsidère son plan', emotion: 'choqué' },
      resolution: { text: 'La *vérité* se révèle', say: 'Les ' + evidence + ' permettent enfin d’expliquer la situation.', action: 'présente la preuve', emotion: 'soulagé' },
      verification: { text: 'Dernière *vérification*', say: 'Une dernière vérification confirme la résolution avant la suite.', action: 'vérifie la conclusion', emotion: 'soulagé' },
      cliffhanger: { text: 'La *suite* commence', say: 'La situation est comprise, mais « ' + subject + ' » ouvre une nouvelle question.', action: 'annonce la suite', emotion: 'surpris' }
    };
    var selected = beats[key];
    if (!selected) return null;
    var actionTopic = norm(subject);
    if (key === 'hook' && has(actionTopic, ['danse', 'danseur', 'choregraphie'])) selected.action = 'danse avec énergie';
    if ((key === 'obstacle' || key === 'twist') && has(actionTopic, ['combat', 'bagarre', 'affrontement', 'battle'])) selected.action = 'frappe avec determination';
    selected.beat = beat.beat;
    return selected;
  }

  function makeScene(beat, continuity) {
    return {
      text: beat.text,
      say: beat.say,
      img: continuity.setting + ', action : ' + beat.action + ', émotion : ' + beat.emotion + ', ' + continuity.visualAnchors + '.',
      beat: beat.beat,
      emotion: beat.emotion,
      action: beat.action,
      setting: continuity.setting
    };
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
    options = options || {};
    var continuity = options.continuity || createContinuity(options);
    var total = targetScenes(options.seconds);
    var scenes = [];
    var usedBeats = {};
    var repeatCount = 0;
    for (var i = 0; i < total; i++) {
      var beat = Object.assign({}, beatAt(i, total, continuity.style, !!options.isSuite));
      if (i === 0 && !options.isSuite) {
        beat = hookFor(continuity.topic, continuity.style);
      }
      var beatKey = beat.beat || ('scene-' + i);
      var occurrence = usedBeats[beatKey] || 0;
      var isRepeat = occurrence > 0;
      if (isRepeat) {
        repeatCount++;
        beat = variantForBeat(beat, repeatCount);
      }
      usedBeats[beatKey] = occurrence + 1;
      if (!isRepeat) {
        if (beat.beat === 'hook' || beat.beat === 'cliffhanger' || beat.beat === 'resolution') {
          if (!beat.say) beat.say = topicSay(beat, continuity, i, total);
        } else {
          var enhanced = storyBeat(beat, continuity);
          if (enhanced) beat = enhanced;
          else beat.say = topicSay(beat, continuity, i, total);
        }
      }
      var candidate = makeScene(beat, continuity);
      var variantAttempts = 0;
      while (duplicateInScenes(candidate, scenes) && variantAttempts < REPEAT_VARIANTS.length * 2) {
        repeatCount++;
        candidate = makeScene(variantForBeat(beat, repeatCount), continuity);
        variantAttempts++;
      }
      if (duplicateInScenes(candidate, scenes)) {
        var details = ['un indice', 'un obstacle', 'une révélation', 'un choix', 'un risque'];
        candidate = makeScene({
          text: clean(beat.text) + ' : *' + details[i % details.length] + '*',
          say: 'Une information nouvelle sur « ' + short(continuity.topic, 36) + ' » fait avancer l’histoire.',
          beat: beat.beat,
          emotion: beat.emotion,
          action: 'découvre un détail nouveau'
        }, continuity);
      }
      scenes.push(candidate);
    }
    return attachDialogue(scenes, continuity);
  }

  function caption(topic, style, title) {
    var subject = clean(topic || title, 80) || 'cette histoire incroyable';
    var hooks = {
      histoire: 'Le point de bascule : ',
      top: 'Le numéro 1 va te surprendre : ',
      astuce: 'À tester avant de conclure : ',
      mythe: 'Mythe ou réalité : ',
      frisson: 'Tu oserais rester jusqu’au bout ? ',
      science: 'Ce résultat change tout : ',
      serial: 'Le prochain choix t’appartient : '
    };
    var questions = {
      histoire: 'Tu penses quoi ? Commente !',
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
        subject + ' : le moment où tout bascule',
        '« ' + subject + ' » : ce que tu as manqué',
        'Histoire : ' + subject + ' — reste pour la fin'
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
        'À 3 h 13 : ' + subject,
        subject + ' — tu oserais rester ?'
      ],
      science: [
        subject + ' : ce qu’il faut comprendre',
        subject + ' : mythe ou fait scientifique ?',
        'Science : ' + subject + ' expliqué simplement'
      ],
      serial: [
        'Drame sériel : ' + subject + ' — qui va trahir ?',
        'À toi de voter : ' + subject,
        'Épisode suivant : ' + subject + ' réserve une surprise'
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
    var scenes = fallbackScenes({ continuity: continuity, seconds: options.seconds, isSuite: options.isSuite });
    return {
      title: continuity.title,
      titleOptions: titleOptions(continuity.topic, continuity.style, continuity.title),
      character: continuity.character,
      hero: continuity.hero || options.hero || 'akira',
      cast: continuity.cast,
      setting: continuity.setting,
      scenes: scenes,
      sceneDurations: sceneDurations(options.seconds),
      caption: caption(continuity.topic, continuity.style, continuity.title),
      hashtags: hashtags(continuity.topic, continuity.style),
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
      if (text && say) {
        candidate = {
          text: text,
          say: say,
          img: clean(sc.img, 500) || fallback[i].img,
          beat: clean(sc.beat, 40) || fallback[i].beat,
          emotion: clean(sc.emotion, 30) || fallback[i].emotion,
          action: clean(sc.action, 60) || fallback[i].action,
          setting: continuity.setting,
          dialogue: sc.dialogue
        };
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
    createContinuity: createContinuity,
    castForHero: castForHero,
    normalizeDialogue: normalizeDialogue,
    attachDialogue: attachDialogue,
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
