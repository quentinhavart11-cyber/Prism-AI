(function () {
  'use strict';

  const menuButton = document.getElementById('menu-toggle');
  const nav = document.getElementById('site-nav');
  if (menuButton && nav) {
    menuButton.addEventListener('click', function () {
      const open = menuButton.getAttribute('aria-expanded') === 'true';
      menuButton.setAttribute('aria-expanded', String(!open));
      nav.classList.toggle('is-open', !open);
    });
    nav.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', function () {
        menuButton.setAttribute('aria-expanded', 'false');
        nav.classList.remove('is-open');
      });
    });
  }

  const form = document.getElementById('brief-form');
  const output = document.getElementById('brief-output');
  const errorBox = document.getElementById('form-error');
  const copyStatus = document.getElementById('copy-status');
  if (!form || !output || !errorBox || !window.AdvertiaBrief) return;

  let currentBrief = null;

  function setText(id, value) {
    document.getElementById(id).textContent = value;
  }

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function clearError() {
    errorBox.textContent = '';
    errorBox.hidden = true;
  }

  function renderBrief(brief) {
    currentBrief = brief;
    setText('output-title', brief.title);
    setText('output-hook', brief.hook);
    setText('output-argument', brief.argument);
    setText('output-story', brief.story);
    setText('output-cta', brief.cta);
    setText('output-hashtags', brief.hashtags);
    copyStatus.textContent = '';
    output.hidden = false;
    output.focus();
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    clearError();
    const data = {};
    new FormData(form).forEach(function (value, key) { data[key] = value; });
    try {
      renderBrief(window.AdvertiaBrief.buildBrief(data));
    } catch (error) {
      output.hidden = true;
      currentBrief = null;
      showError(error.message);
    }
  });

  form.addEventListener('reset', function () {
    output.hidden = true;
    currentBrief = null;
    copyStatus.textContent = '';
    clearError();
  });

  function fallbackCopy(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    if (!copied) throw new Error('Copie impossible dans ce navigateur.');
  }

  document.getElementById('copy-brief').addEventListener('click', async function () {
    if (!currentBrief) return;
    const text = window.AdvertiaBrief.briefToText(currentBrief);
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        fallbackCopy(text);
      }
      copyStatus.textContent = 'Brief copié.';
    } catch (error) {
      copyStatus.textContent = error.message || 'Copie impossible. Utilisez le téléchargement .txt.';
    }
  });

  document.getElementById('download-brief').addEventListener('click', function () {
    if (!currentBrief) return;
    const blob = new Blob([window.AdvertiaBrief.briefToText(currentBrief)], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'brief-advertia.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 0);
    copyStatus.textContent = 'Brief téléchargé.';
  });
}());
