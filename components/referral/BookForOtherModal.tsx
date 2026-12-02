import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Haptics from '@/utils/haptics';
import { useDetailsPalette } from '@/components/vehicle/details/detailsPalette';
import { PF } from '@/components/profile/ProfileParts';

const PURPLE = '#6B5AED';

export type BookForOtherRecipient = {
  name: string;
  mobile: string;
};

type Props = {
  visible: boolean;
  initialValue?: BookForOtherRecipient | null;
  ownMobile?: string;
  confirmLabel?: string;
  onClose: () => void;
  onSave: (recipient: BookForOtherRecipient) => void;
  onClear?: () => void;
};

function normalize10(raw?: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits.slice(-10);
}

export function BookForOtherModal({
  visible,
  initialValue,
  ownMobile,
  confirmLabel = 'Choose Vehicle & Book',
  onClose,
  onSave,
  onClear,
}: Props) {
  const p = useDetailsPalette();
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setName(initialValue?.name || '');
      setMobile(initialValue?.mobile || '');
      setError(null);
    }
  }, [visible, initialValue]);

  const handleSubmit = () => {
    const cleanName = name.trim().replace(/\s+/g, ' ');
    const digits = mobile.replace(/\D/g, '');
    const cleanMobile =
      digits.length === 12 && digits.startsWith('91')
        ? digits.slice(2)
        : digits.length === 11 && digits.startsWith('0')
          ? digits.slice(1)
          : digits;

    if (cleanName.length < 2) {
      setError("Please enter the customer's full name (at least 2 characters).");
      return;
    }
    if (!/^[6-9]\d{9}$/.test(cleanMobile)) {
      setError('Please enter a valid 10-digit Indian mobile number.');
      return;
    }
    const self10 = normalize10(ownMobile);
    if (self10 && cleanMobile === self10) {
      setError("That's your own number. Enter the rider's mobile number, or book directly for yourself.");
      return;
    }

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onSave({ name: cleanName, mobile: cleanMobile });
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={styles.backdrop} onPress={onClose}>
          <Pressable
            style={[styles.card, { backgroundColor: p.page, borderColor: p.border }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.headerRow}>
              <View style={[styles.iconCircle, { backgroundColor: p.purpleBg, borderColor: p.purpleBorder }]}>
                <Feather name="user-plus" size={18} color={PURPLE} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: p.fg }]}>Book for Someone Else</Text>
                <Text style={[styles.subtitle, { color: p.muted }]}>
                  Reserve a vehicle using your account & pay seamlessly
                </Text>
              </View>
              <Pressable
                onPress={onClose}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={[styles.closeBtn, { backgroundColor: p.iconBg }]}
              >
                <Feather name="x" size={16} color={p.sub} />
              </Pressable>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: p.fg }]}>Customer Name</Text>
              <View style={[styles.inputBox, { borderColor: p.border, backgroundColor: p.soft }]}>
                <Feather name="user" size={16} color={p.muted} />
                <TextInput
                  value={name}
                  onChangeText={(t) => {
                    setName(t);
                    if (error) setError(null);
                  }}
                  placeholder="Enter rider's full name"
                  placeholderTextColor={p.muted}
                  autoCapitalize="words"
                  maxLength={80}
                  style={[styles.input, { color: p.fg }]}
                  returnKeyType="next"
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: p.fg }]}>Customer WhatsApp / Mobile Number</Text>
              <View style={[styles.inputBox, { borderColor: p.border, backgroundColor: p.soft }]}>
                <View style={[styles.prefixChip, { borderRightColor: p.border }]}>
                  <Text style={[styles.prefixText, { color: p.fg }]}>+91</Text>
                </View>
                <TextInput
                  value={mobile}
                  onChangeText={(t) => {
                    setMobile(t.replace(/[^\d+\s-]/g, ''));
                    if (error) setError(null);
                  }}
                  placeholder="10-digit mobile number"
                  placeholderTextColor={p.muted}
                  keyboardType="phone-pad"
                  maxLength={14}
                  style={[styles.input, { color: p.fg }]}
                  returnKeyType="done"
                  onSubmitEditing={handleSubmit}
                />
              </View>
            </View>

            {!!error && (
              <View style={[styles.errorBox, { backgroundColor: p.redBg, borderColor: p.redBorder }]}>
                <Feather name="alert-circle" size={14} color={p.red} style={{ marginTop: 1 }} />
                <Text style={[styles.errorText, { color: p.red }]}>{error}</Text>
              </View>
            )}

            <View style={[styles.infoBox, { backgroundColor: p.purpleBg, borderColor: p.purpleBorder }]}>
              <Feather name="message-circle" size={15} color={PURPLE} style={{ marginTop: 1 }} />
              <Text style={[styles.infoText, { color: p.sub }]}>
                WhatsApp booking confirmation & pickup instructions will go directly to their number. You earn 10% commission once new customers complete their trip (existing customers & direct enquiries excluded).
              </Text>
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={handleSubmit}
              style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.88 }]}
            >
              <Text style={styles.primaryBtnText}>{confirmLabel}</Text>
              <Feather name="arrow-right" size={16} color="#FFFFFF" />
            </Pressable>

            {!!initialValue && !!onClear && (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  Haptics.selectionAsync();
                  onClear();
                }}
                style={styles.clearBtn}
              >
                <Text style={[styles.clearBtnText, { color: p.red }]}>Clear & Book for Myself</Text>
              </Pressable>
            )}
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 390,
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 11,
    marginBottom: 16,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontFamily: PF.bold,
    fontSize: 16,
    lineHeight: 21,
  },
  subtitle: {
    fontFamily: PF.medium,
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 2,
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldGroup: {
    marginBottom: 12,
  },
  label: {
    fontFamily: PF.semibold,
    fontSize: 12,
    marginBottom: 6,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 11,
    paddingHorizontal: 12,
  },
  prefixChip: {
    paddingRight: 9,
    borderRightWidth: 1,
  },
  prefixText: {
    fontFamily: PF.semibold,
    fontSize: 13.5,
  },
  input: {
    flex: 1,
    fontFamily: PF.medium,
    fontSize: 14,
    paddingVertical: 10,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 12,
  },
  errorText: {
    flex: 1,
    fontFamily: PF.medium,
    fontSize: 11.5,
    lineHeight: 16,
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 10,
    marginTop: 2,
    marginBottom: 16,
  },
  infoText: {
    flex: 1,
    fontFamily: PF.medium,
    fontSize: 11.5,
    lineHeight: 16,
  },
  primaryBtn: {
    backgroundColor: PURPLE,
    minHeight: 48,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    fontFamily: PF.semibold,
    fontSize: 14.5,
    color: '#FFFFFF',
  },
  clearBtn: {
    marginTop: 10,
    paddingVertical: 8,
    alignItems: 'center',
  },
  clearBtnText: {
    fontFamily: PF.semibold,
    fontSize: 12.5,
  },
});
