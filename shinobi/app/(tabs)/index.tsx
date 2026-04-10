import { Audio } from "expo-av";
import * as Notifications from "expo-notifications";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Button, Platform, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";

const ALERT_THRESHOLD_DBFS = -20;
const SUSTAINED_MS = 500;
const COOLDOWN_MS = 15000;
const UPDATE_INTERVAL_MS = 200;
const MIN_DBFS = -80;
const MAX_DBFS = 0;
const MIN_CIRCLE_SIZE = 80;
const MAX_CIRCLE_SIZE = 220;
const RED_ZONE_RATIO = 0.8;
type OnRecordingStatus = Parameters<
  Audio.Recording["setOnRecordingStatusUpdate"]
>[0];
type RecordingStatus = Parameters<NonNullable<OnRecordingStatus>>[0];

export default function HomeScreen() {
  const recordingRef = useRef<Audio.Recording | null>(null);
  const aboveSinceRef = useRef<number | null>(null);
  const lastAlertAtRef = useRef<number>(0);

  const [isListening, setIsListening] = useState(false);
  const [statusMessage, setStatusMessage] = useState(
    "Tap start to monitor noise.",
  );
  const [levelDbfs, setLevelDbfs] = useState<number | null>(null);
  const circleRatio = useMemo(() => {
    if (levelDbfs === null) {
      return 0;
    }
    const normalized = (levelDbfs - MIN_DBFS) / (MAX_DBFS - MIN_DBFS);
    return Math.min(1, Math.max(0, normalized));
  }, [levelDbfs]);
  const animatedCircleSize = useRef(
    new Animated.Value(MIN_CIRCLE_SIZE),
  ).current;
  const isCircleInRedZone = circleRatio >= RED_ZONE_RATIO;

  useEffect(() => {
    const nextSize =
      MIN_CIRCLE_SIZE + (MAX_CIRCLE_SIZE - MIN_CIRCLE_SIZE) * circleRatio;

    Animated.timing(animatedCircleSize, {
      toValue: nextSize,
      duration: UPDATE_INTERVAL_MS,
      useNativeDriver: false,
    }).start();
  }, [animatedCircleSize, circleRatio]);

  const maybeTriggerAlert = useCallback(async (metering: number) => {
    const now = Date.now();

    if (metering > ALERT_THRESHOLD_DBFS) {
      if (!aboveSinceRef.current) {
        aboveSinceRef.current = now;
      }
      const sustainedFor = now - aboveSinceRef.current;
      const inCooldown = now - lastAlertAtRef.current < COOLDOWN_MS;

      if (sustainedFor >= SUSTAINED_MS && !inCooldown) {
        lastAlertAtRef.current = now;
        aboveSinceRef.current = null;
        setStatusMessage("High noise detected. Alert triggered.");
      }
      return;
    }

    aboveSinceRef.current = null;
  }, []);

  const handleRecordingStatus = useCallback(
    async (status: RecordingStatus) => {
      const metering =
        typeof status.metering === "number" ? status.metering : null;
      setLevelDbfs(metering);

      if (metering !== null) {
        setStatusMessage(`carefully continue`);
        await maybeTriggerAlert(metering);
      }
    },
    [maybeTriggerAlert],
  );

  const stopMonitoring = useCallback(async () => {
    const recording = recordingRef.current;
    if (recording) {
      recording.setOnRecordingStatusUpdate(null);
      await recording.stopAndUnloadAsync();
      recordingRef.current = null;
    }

    await Audio.setAudioModeAsync({
      allowsRecordingIOS: false,
      playsInSilentModeIOS: false,
    });

    setIsListening(false);
    setStatusMessage("Monitoring stopped.");
    aboveSinceRef.current = null;
  }, []);

  const startMonitoring = useCallback(async () => {
    if (Platform.OS === "web") {
      setStatusMessage("Noise monitoring is not supported on web.");
      return;
    }

    const audioPerm = await Audio.requestPermissionsAsync();
    if (!audioPerm.granted) {
      setStatusMessage("Microphone permission is required.");
      return;
    }

    await Notifications.requestPermissionsAsync();

    await Audio.setAudioModeAsync({
      allowsRecordingIOS: true,
      playsInSilentModeIOS: true,
    });

    const recording = new Audio.Recording();
    await recording.prepareToRecordAsync({
      ...Audio.RecordingOptionsPresets.HIGH_QUALITY,
      isMeteringEnabled: true,
    });
    recording.setProgressUpdateInterval(UPDATE_INTERVAL_MS);
    recording.setOnRecordingStatusUpdate((status) => {
      void handleRecordingStatus(status);
    });
    await recording.startAsync();

    recordingRef.current = recording;
    setIsListening(true);
    setStatusMessage("Listening...");
  }, [handleRecordingStatus]);

  useEffect(() => {
    return () => {
      void stopMonitoring();
    };
  }, [stopMonitoring]);

  return (
    <ThemedView style={styles.container}>
      <ThemedText type="title" style={styles.title}>
        Noise Monitor
      </ThemedText>
      <ThemedText>
        Threshold: {ALERT_THRESHOLD_DBFS} dBFS, sustained for{" "}
        {SUSTAINED_MS / 1000}s
      </ThemedText>
      <ThemedText>{statusMessage}</ThemedText>
      <ThemedText>
        Current level:{" "}
        {levelDbfs === null ? "--" : `${levelDbfs.toFixed(1)} dBFS`}
      </ThemedText>
      <View style={styles.radarContainerWrapper}>
        <Animated.View
          style={[
            styles.radarContainer,
            {
              width: animatedCircleSize,
              height: animatedCircleSize,
              backgroundColor: isCircleInRedZone ? "#ef4444" : "#3b82f6",
            },
          ]}
        />
      </View>
      <Button
        title={isListening ? "Stop monitoring" : "Start monitoring"}
        onPress={() => {
          void (isListening ? stopMonitoring() : startMonitoring());
        }}
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    gap: 16,
    justifyContent: "center",
    padding: 20,
  },
  title: {
    fontSize: 32,
    fontWeight: "bold",
    lineHeight: 32,
    textAlign: "center",
  },
  radarContainer: {
    borderRadius: 100,
    alignSelf: "center",
  },
  radarContainerWrapper: {
    backgroundColor: "#f2f2AA",
    justifyContent: "center",
    alignItems: "center",
    width: "100%",
    height: "50%",
    alignSelf: "center",
  },
});
