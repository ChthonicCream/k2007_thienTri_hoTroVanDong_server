'use strict';

const API = (() => {
  async function req(method, url, body) {
    const opts = { method, headers: { 'Content-Type': 'application/json' } };
    if (body !== undefined) opts.body = JSON.stringify(body);
    let res;
    try {
      res = await fetch(url, opts);
    } catch (e) {
      throw new Error('Cannot reach server');
    }
    let data = null;
    try {
      data = await res.json();
    } catch (e) {
      /* no body */
    }
    if (!res.ok) {
      const msg = (data && data.error) ? data.error : ('HTTP ' + res.status);
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function uploadForm(url, formData) {
    let res;
    try {
      res = await fetch(url, { method: 'POST', body: formData });
    } catch (e) {
      throw new Error('Cannot reach server');
    }
    let data = null;
    try {
      data = await res.json();
    } catch (e) {
      /* no body */
    }
    if (!res.ok) {
      const msg = (data && (data.error || data.message)) ? (data.error || data.message) : ('HTTP ' + res.status);
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  return {
    get: (u) => req('GET', u),
    post: (u, b) => req('POST', u, b || {}),
    put: (u, b) => req('PUT', u, b || {}),
    del: (u) => req('DELETE', u),
    upload: (u, formData) => uploadForm(u, formData)
  };
})();
window.API = API;