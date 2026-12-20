(function (global) {
  'use strict';

  var STYLE_TAGS = {
    histoire: '#histoire',
    top: '#top3',
    astuce: '#astuce',
    mythe: '#mythe',
    frisson: '#frisson',
    science: '#science'
  };
  var STOP_WORDS = {
    le: true, la: true, les: true, des: true, du: true, une: true, un: true,
    et: true, est: true, dans: true, pour: true, avec: true, sur: true, qui: true,
    que: true, au: true, aux: true, ce: true, cette: true, mon: true, ma: true,
    mes: true, ton: true, ta: true, tes: true, je: true, tu: true, il: true,
    elle: true, nous: true, vous: true, ils: true, elles: true, mais: true,
    comme: true, plus: true, très: true, trop: true, sans: true, sous: true
  };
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
    return {
      topic: topic,
      style: style,
      title: title,
      character: character,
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
    if (style === 'frisson') return { text: 'Ne regarde *pas* la suite', say: 'Cette histoire commence avec : ' + subject + '.', beat: 'hook', emotion: 'inquiet', action: 'entre dans le décor' };
    if (style === 'science') return { text: 'La science cache *ce secret*', say: 'J’explore une idée surprenante : ' + subject + '.', beat: 'hook', emotion: 'curieux', action: 'examine une expérience' };
    return { text: subject.toUpperCase() + ' ?', say: 'Et si « ' + subject + ' » cachait quelque chose d’incroyable ?', beat: 'hook', emotion: 'curieux', action: 'découvre la situation' };
  }

  function finalFor(style) {
    if (style === 'top') return { text: 'Le *secret* du numéro 1', say: 'La prochaine révélation va contredire tout le classement.', beat: 'cliffhanger', emotion: 'excité', action: 'révèle un secret' };
    if (style === 'astuce') return { text: 'À toi de *tester* maintenant', say: 'Teste la méthode et dis-moi ce que tu as trouvé.', beat: 'cliffhanger', emotion: 'enthousiaste', action: 'invite à participer' };
    if (style === 'mythe') return { text: 'La vérité va te *surprendre*', say: 'La prochaine révélation change tout. Tu restes ?', beat: 'cliffhanger', emotion: 'intéressé', action: 'annonce la suite' };
    if (style === 'frisson') return { text: 'Ne lis pas le *dernier message*', say: 'La prochaine scène va te glacer. Tu restes ?', beat: 'cliffhanger', emotion: 'terrifié', action: 'montre un message' };
    if (style === 'science') return { text: 'La *révélation* continue', say: 'La prochaine découverte pourrait tout changer.', beat: 'cliffhanger', emotion: 'curieux', action: 'annonce la suite' };
    return { text: 'La suite est *encore plus folle*', say: 'La prochaine révélation va tout changer. Tu restes pour la suite ?', beat: 'cliffhanger', emotion: 'surpris', action: 'annonce la suite' };
  }

  function beatAt(index, total, style, isSuite) {
    if (isSuite) {
      if (index === 0) return SUITE_BEATS[0];
      if (index === total - 1) return finalFor(style);
      return SUITE_BEATS[1 + ((index - 1) % (SUITE_BEATS.length - 1))];
    }
    if (index === 0) return hookFor('', style);
    if (index === total - 1) return finalFor(style);
    var pool = BEATS[style] || BEATS.histoire;
    var middle = total - 2;
    var beatIndex = Math.min(pool.length - 1, Math.floor((index - 1) * pool.length / Math.max(1, middle)));
    return pool[beatIndex];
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
    { text: 'La *preuve* est là', say: 'Un détail concret confirme le soupçon.', action: 'examine une preuve nouvelle' },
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
      var beat = beatAt(i, total, continuity.style, !!options.isSuite);
      if (i === 0 && !options.isSuite) {
        beat = hookFor(continuity.topic, continuity.style);
      }
      var beatKey = beat.beat || ('scene-' + i);
      var occurrence = usedBeats[beatKey] || 0;
      if (occurrence > 0) {
        repeatCount++;
        beat = variantForBeat(beat, repeatCount);
      }
      usedBeats[beatKey] = occurrence + 1;
      scenes.push(makeScene(beat, continuity));
    }
    return scenes;
  }

  function caption(topic, style, title) {
    var subject = clean(topic || title, 80) || 'cette histoire incroyable';
    var hooks = {
      histoire: 'Cette histoire va te surprendre…',
      top: 'Le numéro 1 va te choquer…',
      astuce: 'Cette astuce va te faire gagner du temps…',
      mythe: 'Mythe ou réalité ? Cette révélation va surprendre…',
      frisson: 'Ne regarde pas cette histoire jusqu’au bout…',
      science: 'La science réserve une surprise…'
    };
    return clean((hooks[style] || hooks.histoire) + ' ' + subject + ' 👀 Tu penses quoi ?', 200);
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
      character: continuity.character,
      hero: options.hero || 'heros',
      setting: continuity.setting,
      scenes: scenes,
      sceneDurations: sceneDurations(options.seconds),
      caption: caption(continuity.topic, continuity.style, continuity.title),
      hashtags: hashtags(continuity.topic, continuity.style),
      continuity: continuity,
      local: true
    };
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
      if (!text || !say) {
        scenes.push(fallback[i]);
        continue;
      }
      scenes.push({
        text: text,
        say: say,
        img: clean(sc.img, 500) || fallback[i].img,
        beat: clean(sc.beat, 40) || fallback[i].beat,
        emotion: clean(sc.emotion, 30) || fallback[i].emotion,
        action: clean(sc.action, 60) || fallback[i].action,
        setting: continuity.setting
      });
    }
    return scenes;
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
    fallbackScenes: fallbackScenes,
    completeScenes: completeScenes,
    localStory: localStory,
    caption: caption,
    hashtags: hashtags,
    seed: seed
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismVideoStory = api;
})(typeof window !== 'undefined' ? window : globalThis);
