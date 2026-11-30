import React from "react";
import { Pressable as NativePressable, type PressableProps } from "react-native";
import { useInterfaceLanguage } from "../services/interfaceLanguage";
import { translateText } from "./LocalizedText";

export default function LocalizedPressable(props: PressableProps) {
  const { language } = useInterfaceLanguage();
  return (
    <NativePressable
      {...props}
      accessibilityLabel={props.accessibilityLabel ? translateText(props.accessibilityLabel, language) : props.accessibilityLabel}
      accessibilityHint={props.accessibilityHint ? translateText(props.accessibilityHint, language) : props.accessibilityHint}
    />
  );
}
