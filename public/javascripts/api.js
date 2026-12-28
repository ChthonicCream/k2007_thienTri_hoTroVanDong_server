'use strict';

const API = (() => {
  async function req(method, url, body) {
    const opts = { method, headers: { 'Content-Type': 'application/json' } };
    if (body !== undefined) opts.body = JSON.stringify(body);
    return request(url, opts);
  }

  async function request(url, options, useMessage = false) {
    let res;
    try {
      res = await fetch(url, options);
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
      if (res.status === 401 && window.bus) bus.emit('auth:required');
      const msg = data?.error || (useMessage && data?.message) || ('HTTP ' + res.status);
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
    upload: (u, formData) => request(u, { method: 'POST', body: formData }, true)
  };
})();
window.API = API;
