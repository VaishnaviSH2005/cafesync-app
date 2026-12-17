import { platformSettings } from "./operations";

/** The public support details of the platform (safe to show any signed-in café user). */
export async function platformContact() {
  const s = await platformSettings();
  return { name: s.name, email: s.supportEmail, phone: s.supportPhone };
}
