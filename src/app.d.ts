declare global {
  namespace App {
    interface Locals {
      user: import('./lib/server/auth/session').SessionUser | null;
      admin: import('./lib/server/auth/session').SessionUser | null;
    }
    interface Error { message: string }
  }
}
export {};
