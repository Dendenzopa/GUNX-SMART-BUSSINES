import React from "react";
import { TextInput as NativeTextInput, type TextInputProps } from "react-native";
import { useInterfaceLanguage } from "../services/interfaceLanguage";
import { translateText } from "./LocalizedText";

export default function LocalizedTextInput(props: TextInputProps) {
  const { language } = useInterfaceLanguage();
  return (
    <NativeTextInput
      {...props}
      placeholder={props.placeholder ? translateText(props.placeholder, language) : props.placeholder}
      accessibilityLabel={props.accessibilityLabel ? translateText(props.accessibilityLabel, language) : props.accessibilityLabel}
    />
  );
}
