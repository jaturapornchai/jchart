import { LanguageProvider } from "@/components/LanguageProvider";
import { TradingForecastApp } from "@/components/TradingForecastApp";

export const dynamic = "force-dynamic";

export default function HomePage() {
  return (
    <LanguageProvider>
      <TradingForecastApp />
    </LanguageProvider>
  );
}
