package com.mtchating.app;

import android.content.Context;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "CallAudio")
public class CallAudioPlugin extends Plugin {

    private AudioManager audioManager;

    @PluginMethod
    public void startCallAudio(PluginCall call) {
        try {
            audioManager = (AudioManager)
                getContext().getSystemService(Context.AUDIO_SERVICE);

            audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);

            setSpeakerRoute(false);
            call.resolve();
        } catch (Exception e) {
            call.reject("Audio setup failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void setSpeaker(PluginCall call) {
        try {
            boolean enabled = call.getBoolean("enabled", false);

            if (audioManager == null) {
                audioManager = (AudioManager)
                    getContext().getSystemService(Context.AUDIO_SERVICE);
            }

            audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);
            setSpeakerRoute(enabled);
            call.resolve();
        } catch (Exception e) {
            call.reject("Speaker change failed: " + e.getMessage());
        }
    }

    private void setSpeakerRoute(boolean enabled) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            int targetType = enabled
                ? AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                : AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;

            for (AudioDeviceInfo device :
                    audioManager.getAvailableCommunicationDevices()) {
                if (device.getType() == targetType) {
                    if (audioManager.setCommunicationDevice(device)) {
                        return;
                    }
                    throw new IllegalStateException("Audio device routing failed");
                }
            }
            throw new IllegalStateException(
                enabled ? "Speaker not available" : "Earpiece not available"
            );
        } else {
            audioManager.setSpeakerphoneOn(enabled);
        }
    }

    @PluginMethod
    public void stopCallAudio(PluginCall call) {
        try {
            if (audioManager != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    audioManager.clearCommunicationDevice();
                }

                audioManager.setSpeakerphoneOn(false);
                audioManager.setMode(AudioManager.MODE_NORMAL);
            }

            call.resolve();
        } catch (Exception e) {
            call.reject("Audio reset failed: " + e.getMessage());
        }
    }
}
