export function browserAuthConfig(protocol: string, host: string, projectId: string, configuredDomain?: string) {
  const sameOrigin = protocol === 'https:';
  return {
    authDomain: sameOrigin ? host : configuredDomain || `${projectId}.firebaseapp.com`,
    redirectSupported: sameOrigin
  };
}
