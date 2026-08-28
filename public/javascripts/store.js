'use strict';

const bus = (() => {
  const map = {};
  return {
    on(event, fn) {
      (map[event] = map[event] || []).push(fn);
      return () => this.off(event, fn);
    },
    off(event, fn) {
      const list = map[event];
      if (!list) return;
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    emit(event, payload) {
      (map[event] || []).slice().forEach((fn) => {
        try {
          fn(payload);
        } catch (e) {
          console.error('[bus]', event, e);
        }
      });
    }
  };
})();

const Store = {
  devices: [],
  selectedDeviceId: null,
  exercises: [],
  live: {
    online: false,
    status: 'OFFLINE',
    device: null,
    state: {},
    motor1: { speed: 0, direction: 'STOP', running: false },
    motor2: { speed: 0, direction: 'STOP', running: false }
  },
  session: null,
  series: { labels: [], motor1: [], motor2: [] },
  ackStatus: {},
  ota: null,
  otaActive: false
};

function getSelectedDevice() {
  if (Store.selectedDeviceId) {
    const d = Store.devices.find((x) => x.id === Store.selectedDeviceId);
    if (d) return d;
  }
  return Store.devices.find((x) => x.online) || Store.devices[0] || null;
}

function setSelectedDevice(id) {
  Store.selectedDeviceId = id;
  bus.emit('device:selected', id);
}

function deviceList() {
  return API.get('/api/devices');
}

function refreshDevices() {
  return deviceList().then((list) => {
    Store.devices = list || [];
    const sd = getSelectedDevice();
    if (sd) {
      const st = Store.devices.find((x) => x.id === sd.id);
      Store.selectedDeviceId = st ? st.id : null;
    }
    Store.live.online = !!(sd && sd.online);
    Store.live.status = sd ? sd.status : 'OFFLINE';
    bus.emit('devices:changed');
    return Store.devices;
  });
}

window.bus = bus;
window.Store = Store;
window.getSelectedDevice = getSelectedDevice;
window.setSelectedDevice = setSelectedDevice;
window.refreshDevices = refreshDevices;