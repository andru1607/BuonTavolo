/* GoodDiner: Cloudflare Turnstile browser adapter.
   Publishable SITE key only. Supabase Auth must validate tokens server-side. */
(() => {
  'use strict';
  const config = window.GOODDINER_PUBLIC_CONFIG || {};
  const siteKey = String(config.turnstileSiteKey || '').trim();
  const scriptId = 'gd-turnstile-sdk';
  const tokenMaxAgeMs = 4 * 60 * 1000; // Cloudflare tokens expire after 5 minutes.
  let loading = false;
  const widgets = new Map();       // slot => widget record
  const verifiedAt = new WeakMap(); // form => token issuance receipt
  const enabled = () => Boolean(siteKey);
  const slotFor = form => form?.querySelector?.('[data-gd-captcha]');
  const inputFor = form => form?.querySelector?.('[name="captchaToken"]');
  const statusFor = form => form?.querySelector?.('[data-gd-captcha-status]');
  const message = (form, text) => {
    const status = statusFor(form);
    if (status) status.textContent = text;
  };
  const clearToken = form => {
    const input = inputFor(form);
    if (input) input.value = '';
    if (form) verifiedAt.delete(form);
  };

  function cleanup() {
    const previous = [...widgets.values()];
    widgets.clear(); // Invalidate callbacks before removing old widgets.
    for (const record of previous) {
      clearToken(record.form);
      try { if (record.id != null) window.turnstile?.remove(record.id); } catch {}
    }
  }

  function mount() {
    if (!siteKey) return;
    const slots = document.querySelectorAll('[data-gd-captcha]');
    if (!slots?.length) return;
    if (!window.turnstile) {
      if (loading || document.getElementById(scriptId)) return;
      loading = true;
      const script = document.createElement('script');
      script.id = scriptId;
      script.async = true;
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.onload = () => { loading = false; mount(); };
      script.onerror = () => {
        loading = false;
        script.remove();
        document.querySelectorAll('[data-gd-captcha]').forEach(slot => {
          message(slot.closest('form'), 'La verifica anti-bot non si carica. Controlla la rete e riapri il modulo.');
        });
      };
      document.head.appendChild(script);
      return;
    }
    slots.forEach(slot => {
      if (widgets.has(slot)) return;
      const form = slot.closest('form');
      const input = inputFor(form);
      if (!input || !form) return;
      const record = {form, id: null, claimed: false};
      widgets.set(slot, record);
      clearToken(form);
      const current = () => widgets.get(slot) === record && !record.claimed && slotFor(form) === slot && slot.isConnected !== false;
      try {
        const id = window.turnstile.render(slot, {
          sitekey: siteKey,
          size: slot.clientWidth > 0 && slot.clientWidth < 300 ? 'compact' : 'flexible',
          theme: 'light', language: 'it', 'response-field': false,
          action: String(slot.dataset.gdCaptcha || 'signup'),
          callback(token) {
            if (!current()) return;
            clearToken(form);
            if (typeof token === 'string' && token) {
              input.value = token;
              verifiedAt.set(form, {value: token, at: Date.now()});
              message(form, 'Verifica completata. Puoi proseguire.');
            } else {
              message(form, 'La verifica non è riuscita. Riprova.');
            }
          },
          'expired-callback'() {
            if (!current()) return;
            clearToken(form);
            message(form, 'La verifica è scaduta. Completa nuovamente il controllo.');
          },
          'error-callback'() {
            if (!current()) return;
            clearToken(form);
            message(form, 'La verifica anti-bot non è riuscita. Riprova o riapri il modulo.');
          }
        });
        if (id !== null && id !== undefined) record.id = id;
        else {
          widgets.delete(slot);
          clearToken(form);
          message(form, 'Verifica anti-bot non disponibile. Riapri il modulo.');
        }
      } catch {
        widgets.delete(slot);
        clearToken(form);
        message(form, 'Verifica anti-bot non disponibile. Riapri il modulo.');
      }
    });
  }

  function token(form, required = false) {
    if (!siteKey) {
      if (required) throw Error('Verifica anti-bot non configurata. Non è possibile proseguire.');
      return null;
    }
    const slot = slotFor(form);
    if (!slot || slot.isConnected === false || widgets.get(slot)?.id == null) {
      message(form, 'La verifica si sta caricando. Attendi o riapri il modulo.');
      throw Error('Verifica anti-bot non pronta. Attendi qualche istante.');
    }
    const value = String(inputFor(form)?.value || '');
    const verified = verifiedAt.get(form);
    if (!value || !verified || verified.value !== value || !Number.isFinite(verified.at)) {
      message(form, 'Completa la verifica anti-bot prima di proseguire.');
      throw Error('Completa la verifica anti-bot prima di proseguire.');
    }
    if (Date.now() - verified.at >= tokenMaxAgeMs || Date.now() < verified.at) {
      resetFor(form);
      message(form, 'La verifica è scaduta. Completala di nuovo.');
      throw Error('La verifica anti-bot è scaduta. Completala di nuovo.');
    }
    return value;
  }

  function resetFor(form) {
    if (!form) return;
    clearToken(form);
    const record = widgets.get(slotFor(form));
    if (record?.claimed) { retryFor(form); return; }
    const id = record?.id;
    if (id != null) {
      try { window.turnstile?.reset(id); } catch {}
    }
  }

  function retryFor(form) {
    if (!form || form.isConnected === false) return;
    const slot = slotFor(form);
    if (!slot || slot.isConnected === false) return;
    const record = widgets.get(slot);
    widgets.delete(slot); // Invalidate pending callbacks before destroying widget.
    clearToken(form);
    try { if (record?.id != null) window.turnstile?.remove(record.id); } catch {}
    message(form, 'Preparazione della verifica di sicurezza…');
    mount();
  }
  document.addEventListener?.('click', event => {
    const retry=event.target?.closest?.('[data-gd-captcha-retry]');
    if (!retry || retry.closest?.('[aria-busy="true"]')) return;
    retryFor(retry.closest('form'));
  });

  // A submitter can claim a challenge once; provider validation remains mandatory.
  function take(form, required = false) {
    const value = token(form, required);
    const record = widgets.get(slotFor(form));
    if (record) record.claimed = true;
    clearToken(form);
    return value;
  }

  window.GoodDinerCaptcha = Object.freeze({ enabled, mount, cleanup, token, take, resetFor, retryFor });
})();
