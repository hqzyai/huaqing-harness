/** Derive a credential reference bound to one plugin and service URL. */
export async function credentialName(name, baseUrl) {
  const input = new TextEncoder().encode(new URL(baseUrl).href.replace(/\/+$/, ''));
  const digest = await crypto.subtle.digest('SHA-256', input);
  return name.toUpperCase() + '_' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
