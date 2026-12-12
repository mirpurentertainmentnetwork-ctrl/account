function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    Boolean(navigator.credentials && typeof navigator.credentials.create === 'function')
  );
}

export interface RegisteredPasskeyResult {
  credentialId: string;
  publicKeySpki: string;
  algorithm: number;
  deviceName: string;
}

export async function registerPasskey(params: {
  uid: string;
  email: string;
  displayName: string;
  deviceName?: string;
}): Promise<RegisteredPasskeyResult> {
  if (!isWebAuthnSupported()) {
    throw new Error('Passkeys / WebAuthn are not supported in this browser or context.');
  }

  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  const userIdBytes = new TextEncoder().encode(params.uid);

  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: {
        name: 'Socializor Account',
        id: window.location.hostname,
      },
      user: {
        id: userIdBytes,
        name: params.email,
        displayName: params.displayName,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 }, // ES256
        { type: 'public-key', alg: -257 }, // RS256
      ],
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'preferred',
      },
      timeout: 60000,
      attestation: 'none',
    },
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error('Passkey registration was cancelled or returned no credential.');
  }

  const response = credential.response as AuthenticatorAttestationResponse;
  const spkiBuffer =
    typeof response.getPublicKey === 'function' ? response.getPublicKey() : null;
  const publicKeySpki = spkiBuffer
    ? bufferToBase64Url(spkiBuffer)
    : bufferToBase64Url(response.attestationObject);
  const algorithm =
    typeof response.getPublicKeyAlgorithm === 'function'
      ? response.getPublicKeyAlgorithm()
      : -7;

  return {
    credentialId: credential.id,
    publicKeySpki,
    algorithm,
    deviceName: params.deviceName?.trim() || `${navigator.platform || 'Device'} Passkey`,
  };
}

export interface PasskeyAssertionResult {
  credentialId: string;
  clientDataJson: string;
  authenticatorData: string;
  signature: string;
}

export async function authenticateWithPasskey(): Promise<PasskeyAssertionResult> {
  if (!isWebAuthnSupported()) {
    throw new Error('Passkeys / WebAuthn are not supported in this browser or context.');
  }

  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);

  const credential = (await navigator.credentials.get({
    publicKey: {
      challenge,
      rpId: window.location.hostname,
      userVerification: 'preferred',
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error('No passkey credential returned.');
  }

  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    credentialId: credential.id,
    clientDataJson: bufferToBase64Url(response.clientDataJSON),
    authenticatorData: bufferToBase64Url(response.authenticatorData),
    signature: bufferToBase64Url(response.signature),
  };
}
