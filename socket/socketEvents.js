'use strict';

module.exports = {
  NAMESPACES: {
    DEVICE: '/device', // ESP32
    WEB: '/' // browser
  },

  // ESP32 -> Backend (namespace /device)
  DEVICE_CONNECTED: 'device_connected',
  DEVICE_HEARTBEAT: 'device_heartbeat',
  DEVICE_TELEMETRY: 'device_telemetry',
  DEVICE_EVENT: 'device_event',
  DEVICE_ACK: 'device_ack',
  COMMAND_ACK: 'command_ack', // alias used for OTA flow
  DEVICE_ERROR: 'device_error',

  // Backend -> ESP32 (namespace /device)
  DEVICE_COMMAND: 'device:command',
  ESP_EXERCISE_START: 'exercise:start',
  ESP_EXERCISE_PAUSE: 'exercise:pause',
  ESP_EXERCISE_RESUME: 'exercise:resume',
  ESP_EXERCISE_STOP: 'exercise:stop',
  ESP_MOTOR_CONTROL: 'motor:control',
  ESP_MOTOR_STOP: 'motor:stop',
  ESP_EMERGENCY_STOP: 'emergency:stop',
  OTA_START: 'ota:start',

  // ESP32 -> Backend (OTA flow, namespace /device)
  OTA_STARTED: 'ota:started',
  OTA_PROGRESS: 'ota:progress',
  OTA_VERIFYING: 'ota:verifying',
  OTA_INSTALLING: 'ota:installing',
  OTA_REBOOTING: 'ota:rebooting',
  OTA_COMPLETED: 'ota:completed',
  OTA_FAILED: 'ota:failed',

  // Frontend -> Backend (namespace /)
  WEB_MANUAL_CONTROL: 'command:manual',
  WEB_EXERCISE_START: 'exercise:start',
  WEB_EXERCISE_PAUSE: 'exercise:pause',
  WEB_EXERCISE_RESUME: 'exercise:resume',
  WEB_EXERCISE_STOP: 'exercise:stop',
  WEB_STOP: 'stop',
  WEB_EMERGENCY_STOP: 'emergency_stop',

  // Backend -> Frontend (namespace /)
  WEB_DEVICE_STATUS: 'device:status',
  WEB_DEVICE_TELEMETRY: 'device:telemetry',
  WEB_DEVICE_EVENT: 'device:event',
  WEB_DEVICE_ACK: 'device:ack',
  WEB_EXERCISE_STARTED: 'exercise:started',
  WEB_EXERCISE_UPDATED: 'exercise:updated',
  WEB_EXERCISE_PAUSED: 'exercise:paused',
  WEB_EXERCISE_RESUMED: 'exercise:resumed',
  WEB_EXERCISE_COMPLETED: 'exercise:completed',
  WEB_EXERCISE_STOPPED: 'exercise:stopped',
  WEB_EMERGENCY_STOPPED: 'emergency:stopped',
  WEB_SESSION_CREATED: 'session:created',
  WEB_SESSION_UPDATED: 'session:updated',
  WEB_OTA_STATUS: 'ota:status',
  WEB_OTA_SUCCESS: 'ota:success',
  WEB_OTA_FAILED: 'ota:failed',

  // Legacy compatibility (namespace /)
  LEGACY_MESSAGE: 'message',
  LEGACY_GET_DATA: 'web-get-data',
  LEGACY_SEND_DATA: 'web-send-data',
  LEGACY_SERVO1: 'servo1',
  LEGACY_SERVO2: 'servo2'
};