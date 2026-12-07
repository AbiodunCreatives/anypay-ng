import type { Metadata } from "next";
import { AuthFlow } from "@/components/merchant/AuthFlow";

export const metadata: Metadata = { title: "Sign in to AnyPay" };
export default function SignInPage() { return <AuthFlow mode="signin" />; }
