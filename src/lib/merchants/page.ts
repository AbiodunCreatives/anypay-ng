import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { merchantFromToken, SESSION_COOKIE } from "./service";

/** For server pages under /merchant: the signed-in merchant, or a redirect to sign up. */
export async function requireMerchantPage() {
  const jar = await cookies();
  const m = await merchantFromToken(jar.get(SESSION_COOKIE)?.value);
  if (!m) redirect("/merchant/signup");
  return m;
}
