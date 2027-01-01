(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AdvertiaBrief = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const objectives = {
    decouvrir: { label: 'Faire découvrir', cta: 'Découvrir' },
    clients: { label: 'Attirer des clients', cta: 'Venir découvrir' },
    produit: { label: 'Présenter un produit', cta: 'Découvrir la sélection' },
    ventes: { label: 'Générer des ventes', cta: 'Passer à l’action' }
  };
  const networks = ['Instagram', 'TikTok', 'Facebook', 'YouTube'];
  const durations = ['10', '15', '20', '30', '45'];
  const styles = ['luxe', 'cinematographique', 'minimaliste', 'dynamique', 'moderne', 'commercial', 'gastronomique'];

  function clean(value) {
    return String(value == null ? '' : value).trim().replace(/\s+/g, ' ');
  }

  function validate(input) {
    const data = input || {};
    const errors = [];
    if (!clean(data.business)) errors.push('Indiquez le nom ou l’enseigne.');
    if (!clean(data.activity)) errors.push('Indiquez votre activité.');
    if (clean(data.business).length > 80) errors.push('Le nom ou l’enseigne ne doit pas dépasser 80 caractères.');
    if (clean(data.activity).length > 100) errors.push('L’activité ne doit pas dépasser 100 caractères.');
    if (clean(data.audience).length > 100) errors.push('La clientèle ne doit pas dépasser 100 caractères.');
    if (clean(data.description).length > 500) errors.push('La description ne doit pas dépasser 500 caractères.');
    if (data.objective && !objectives[data.objective]) errors.push('Choisissez un objectif valide.');
    if (data.network && !networks.includes(data.network)) errors.push('Choisissez un réseau valide.');
    if (data.duration && !durations.includes(String(data.duration))) errors.push('Choisissez une durée valide.');
    if (data.style && !styles.includes(data.style)) errors.push('Choisissez un style valide.');
    return errors;
  }

  function slug(value) {
    return clean(value)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .slice(0, 24);
  }

  function buildBrief(input) {
    const source = input || {};
    const data = {
      business: clean(source.business),
      activity: clean(source.activity),
      audience: clean(source.audience) || 'votre clientèle',
      objective: clean(source.objective) || 'decouvrir',
      network: clean(source.network) || 'Instagram',
      duration: clean(source.duration) || '15',
      style: clean(source.style) || 'moderne',
      description: clean(source.description)
    };
    const errors = validate(data);
    if (errors.length) throw new Error(errors.join(' '));

    const objective = objectives[data.objective];
    const hooks = {
      decouvrir: `Découvrez ${data.business} : ${data.activity} pour ${data.audience}.`,
      clients: `${data.business} : ${data.activity} pour ${data.audience}.`,
      produit: `Découvrez ${data.activity} chez ${data.business}.`,
      ventes: `Choisissez ${data.business} pour ${data.activity} qui vous ressemble.`
    };
    const brief = {
      business: data.business,
      activity: data.activity,
      audience: data.audience,
      objective: data.objective,
      objectiveLabel: objective.label,
      network: data.network,
      duration: data.duration,
      style: data.style,
      description: data.description,
      title: `${data.business} — ${objective.label}`,
      hook: hooks[data.objective],
      argument: `Mettez en avant ${data.activity} et l’identité de ${data.business} auprès de ${data.audience}.`,
      story: `Un format ${data.duration} secondes au style ${data.style}, pensé pour ${data.network} et ${data.audience}.`,
      cta: `${objective.cta} ${data.business}`
    };
    const tags = [slug(data.business), slug(data.activity), slug(data.network)].filter(Boolean);
    brief.hashtags = Array.from(new Set(tags)).map(function (tag) { return '#' + tag; }).join(' ');
    return brief;
  }

  function briefToText(brief) {
    const lines = [
      'BRIEF ADVERTIA',
      brief.title,
      '',
      'Accroche : ' + brief.hook,
      'Argument de vente : ' + brief.argument,
      'Histoire courte : ' + brief.story,
      'Appel à l’action : ' + brief.cta,
      'Hashtags : ' + brief.hashtags,
      'Réseau : ' + brief.network,
      'Durée : ' + brief.duration + ' secondes',
      'Style : ' + brief.style
    ];
    if (brief.description) lines.push('', 'Contexte : ' + brief.description);
    lines.push('', 'Brief généré localement à partir des informations saisies. À valider avant production.');
    return lines.join('\n');
  }

  return { buildBrief: buildBrief, briefToText: briefToText, validate: validate, slug: slug };
}));
