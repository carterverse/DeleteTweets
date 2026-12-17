'use strict';
// Chrome serializes this entire function into the isolated world of the work tab.
// No credentials, private endpoints, network calls, or page-provided code.
async function inspectPost(target, phase) {
  const {id, handle} = target;
  const fail = reason => { throw new Error(reason); };
  const all = (selector, root = document) => [...root.querySelectorAll(selector)]
    .filter(e => e.isConnected && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
  const one = (sel, root) => {
    const nodes = all(sel, root);
    if (nodes.length > 1) fail('Ambiguous controls');
    return nodes[0];
  };
  const pathOf = a => {
    if (!a) return '';
    const u = new URL(a.href);
    return u.origin === 'https://x.com' ? u.pathname.toLowerCase() : '';
  };
  const textOf = e => e.innerText.trim().replace(/\s+/g, ' ');
  const wait = (probe, ms = 6500) => new Promise((resolve, reject) => {
    const stop = () => { clearTimeout(timer); observer.disconnect(); };
    const test = () => {
      try {
        const answer = probe();
        if (answer) { stop(); resolve(answer); }
      } catch(e) { stop(); reject(e); }
    };
    const observer = new MutationObserver(test);
    const timer = setTimeout(() => { stop(); reject(new Error('Timed out waiting for X')); }, ms);
    observer.observe(document, {childList:true, subtree:true, attributes:true, characterData:true});
    test();
  });
  const path = '/' + handle + '/status/' + id;
  const toast = '[data-testid="toast"]';
  const dialog = '[role="dialog"],[role="alertdialog"]';
  const menu = '[role="menu"]';
  const hasWarning = () => all(toast).length || all('[data-testid="error-detail"],[data-testid="error-boundary"]').length;
  function identity() {
    if (!/^[1-9][0-9]{0,19}$/.test(id) || !/^[a-z0-9_]{1,15}$/.test(handle) ||
        location.origin !== 'https://x.com' || location.pathname.toLowerCase() !== path ||
        location.search || location.hash || window !== window.top) fail('Wrong post URL');
    if (hasWarning()) fail('X displayed a notice. Check the work tab.');
    const profile = one('a[data-testid="AppTabBar_Profile_Link"]');
    if (!profile) return false;
    if (pathOf(profile) !== '/' + handle) fail('Signed-in profile does not match');
    return true;
  }
  function pointsToPost(article) {
    const timed = all('a[href]', article).filter(a =>
      a.querySelector('time') && a.closest('article') === article &&
      !a.closest('[role="link"] [role="link"]'));
    return timed.length === 1 && pathOf(timed[0]) === path;
  }
  function findPost() {
    if (!identity()) return null;
    const articles = all('article[data-testid="tweet"]').filter(pointsToPost);
    if (articles.length > 1) fail('Multiple matching posts');
    const article = articles[0];
    if (!article) return null;
    if (all('[data-testid="socialContext"]',article).length) fail('Pinned or shared post. Check manually.');
    const author = one('[data-testid="User-Name"]',article);
    if (!author || !all('a[href]',author).some(a => pathOf(a) === '/' + handle)) return null;
    const caret = one('[data-testid="caret"]',article);
    if (!caret || caret.closest('article') !== article) return null;
    return {article, caret};
  }
  let sent = false;
  try {
    if (!['check','menu','submit'].includes(phase)) fail('Invalid step');
    if (phase === 'submit') {
      // Keep references in the extension's isolated world across these two steps.
      // A reload, different target or replaced confirmation invalidates the operation.
      const ticket = globalThis.__dtTicket;
      delete globalThis.__dtTicket;
      if (!ticket || ticket.path !== path || Date.now() - ticket.created > 8000 ||
          !identity() || !ticket.article.isConnected || !ticket.caret.isConnected || !pointsToPost(ticket.article) ||
          ticket.box !== one(dialog) || ticket.button !== one('[data-testid="confirmationSheetConfirm"]',ticket.box) ||
          !/^(?:Delete post|Delete Tweet)\? /i.test(textOf(ticket.box)) || textOf(ticket.button) !== 'Delete' ||
          ticket.button.disabled || ticket.button.getAttribute('aria-disabled') === 'true') fail('Confirmation no longer matches');
      // Avoid attributing old notifications to this submission.
      if (document.querySelector(toast)) fail('Existing notification. Review the work tab.');
      sent = true;
      ticket.button.click();
      await wait(() => {
        const message = one(toast);
        if (!message) return false;
        if (!/^(?:(?:Your )?(?:post|tweet) (?:was |has been )?deleted)[.!]?$/i.test(textOf(message)))
          fail('Unrecognized X notification');
        return !ticket.box.isConnected || !all(dialog).length;
      },12000);
      return {state:'acknowledged',id};
    }
    delete globalThis.__dtTicket;
    const hit = await wait(findPost,12000);
    if (all(dialog).length) fail('An unrelated dialog is open');
    if (phase === 'check') {
      if (all(menu).length) fail('An unrelated menu is open');
      return {state:'ready', id};
    }
    if (phase === 'menu') {
      if (all(menu).length) fail('An unrelated menu is open');
      hit.caret.click();
      const item = await wait(() => {
        const m = one(menu);
        if (!m) return null;
        const matches = all('[role="menuitem"]',m).filter(x => textOf(x) === 'Delete');
        if (matches.length > 1) fail('Ambiguous Delete command');
        return matches[0];
      });
      if (findPost()?.article !== hit.article || all(dialog).length || !item.isConnected)
        fail('The post or menu changed');
      item.click();
      const ticket = await wait(() => {
        if (!identity()) fail('Profile changed');
        const box = one(dialog);
        if (!box) return null;
        const button = one('[data-testid="confirmationSheetConfirm"]',box);
        if (!button) return null;
        if (!/^(?:Delete post|Delete Tweet)\? /i.test(textOf(box)) || textOf(button) !== 'Delete')
          fail('Unrecognized confirmation. Only English X is supported.');
        return {box,button,article:hit.article,caret:hit.caret,path,created:Date.now()};
      });
      globalThis.__dtTicket = ticket;
      return {state:'prepared', id, documentPath:path};
    }

  } catch(e) {
    return {state:sent?'uncertain':'stopped', reason:e.message};
  }
}
