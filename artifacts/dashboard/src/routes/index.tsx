import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Shield, Code, Server, Webhook, Menu, X, Check } from "lucide-react";
import { useState } from "react";
import logoAsset from "@/assets/luarguard-logo.png.asset.json";

export const Route = createFileRoute("/")({
  component: Index,
});

const DISCORD_INVITE_URL = "https://discord.gg/rd5zccyBKm";

function Index() {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-primary/30 selection:text-primary font-sans">
      <Navbar mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} />
      <main>
        <HeroSection />
        <ValuePropsSection />
        <PricingSection />
      </main>
      <Footer />
    </div>
  );
}

function Navbar({
  mobileOpen,
  setMobileOpen,
}: {
  mobileOpen: boolean;
  setMobileOpen: (v: boolean) => void;
}) {
  return (
    <header className="sticky top-0 z-50 glass-panel border-x-0 border-t-0">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6 lg:px-8">
        <a href="/" className="flex items-center gap-3">
          <img src={logoAsset.url} alt="LuarGuard" className="h-10 w-auto rounded-md" />
        </a>

        <nav className="hidden items-center gap-8 md:flex">
          <a href="#features" className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
            Features
          </a>
          <a href="#pricing" className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
            Pricing
          </a>
          <a href={DISCORD_INVITE_URL} className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
            Discord
          </a>
        </nav>

        <div className="hidden items-center gap-4 md:flex">
          <a href="/dashboard" className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
            Log in
          </a>
          <a href="/dashboard">
            <Button size="sm" className="bg-primary text-primary-foreground hover:bg-primary/90 rounded-md font-medium px-4">
              Dashboard
            </Button>
          </a>
        </div>

        <button
          className="inline-flex items-center justify-center rounded-md p-2 text-muted-foreground md:hidden"
          onClick={() => setMobileOpen(!mobileOpen)}
          aria-label="Toggle menu"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="glass-panel border-t border-b-0 px-6 py-6 md:hidden">
          <nav className="flex flex-col gap-6">
            <a href="#features" className="text-sm font-medium text-muted-foreground hover:text-foreground">
              Features
            </a>
            <a href="#pricing" className="text-sm font-medium text-muted-foreground hover:text-foreground">
              Pricing
            </a>
            <a href={DISCORD_INVITE_URL} className="text-sm font-medium text-muted-foreground hover:text-foreground">
              Discord
            </a>
            <div className="flex flex-col gap-3 pt-4 border-t border-white/10">
              <a href="/dashboard" className="w-full">
                <Button variant="outline" className="w-full border-white/10 text-foreground bg-transparent hover:bg-white/5">
                  Log in
                </Button>
              </a>
              <a href="/dashboard" className="w-full">
                <Button className="w-full bg-primary text-primary-foreground hover:bg-primary/90">
                  Dashboard
                </Button>
              </a>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}

function HeroSection() {
  return (
    <section className="relative px-6 pb-32 pt-32 lg:px-8 flex flex-col items-center justify-center min-h-[70vh]">
      <div className="mx-auto max-w-4xl text-center flex flex-col items-center">
        <img src={logoAsset.url} alt="LuarGuard" className="h-32 w-auto sm:h-40 rounded-xl mb-10 shadow-2xl shadow-primary/20" />
        <h1 className="text-5xl font-bold tracking-tight text-foreground sm:text-6xl lg:text-7xl leading-[1.1]">
          Secure and distribute <br className="hidden sm:block" />
          Lua scripts.
        </h1>
        
        <p className="mx-auto mt-8 max-w-2xl text-lg text-muted-foreground leading-relaxed">
          HWID locking, script obfuscation, and automated Discord bot key generation. 
          The complete infrastructure for Roblox script creators to monetize safely.
        </p>

        <div className="mt-12 flex flex-col items-center justify-center gap-4 sm:flex-row w-full sm:w-auto">
          <a href="/dashboard" className="w-full sm:w-auto">
            <Button size="lg" className="w-full bg-primary text-primary-foreground hover:bg-primary/90 px-8 h-12 rounded-md text-base font-medium">
              Start Building
            </Button>
          </a>
          <a href="#features" className="w-full sm:w-auto">
            <Button size="lg" variant="outline" className="w-full border-white/12 bg-transparent text-foreground hover:bg-white/5 px-8 h-12 rounded-md text-base font-medium">
              Explore Platform
            </Button>
          </a>
        </div>
      </div>
    </section>
  );
}

function ValuePropsSection() {
  const capabilities = [
    {
      title: "HWID-Locked Execution",
      description: "Prevent unauthorized script sharing. Each buyer's key is cryptographically tied to their specific hardware ID upon first execution.",
      icon: Shield,
    },
    {
      title: "Server-Side Obfuscation",
      description: "Your original source code never touches the client. We automatically obfuscate and serve the loader payload securely via our panel API.",
      icon: Code,
    },
    {
      title: "Discord Bot Automation",
      description: "Automate sales and delivery. Users generate, reset, and manage their keys directly from your Discord server using our pre-built bot.",
      icon: Webhook,
    },
    {
      title: "Centralized Panel Management",
      description: "Deploy updates instantly. Update your raw Lua code in the dashboard once, and it instantly propagates to all active keys and loader endpoints.",
      icon: Server,
    },
  ];

  return (
    <section id="features" className="px-6 py-32 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="mb-20">
          <h2 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Technical Capabilities
          </h2>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {capabilities.map((cap) => (
            <div key={cap.title} className="glass-card rounded-xl p-8 flex flex-col items-start text-left">
              <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10 border border-primary/20">
                <cap.icon className="h-6 w-6 text-primary" />
              </div>
              <h3 className="text-xl font-bold text-foreground mb-3">{cap.title}</h3>
              <p className="text-muted-foreground leading-relaxed">
                {cap.description}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function PricingSection() {
  const plans = [
    {
      name: "Free Trial",
      price: "$0",
      period: "once",
      features: [
        "75 HWID-locked keys",
        "2 active panels",
        "Discord bot integration",
        "Execution logging",
      ],
      highlighted: false,
    },
    {
      name: "Basic",
      price: "$3.50",
      period: "per month",
      features: [
        "300 HWID-locked keys",
        "2 active panels",
        "3 hosting regions",
        "FFA script mode",
        "Discord webhook logs",
      ],
      highlighted: false,
    },
    {
      name: "Plus",
      price: "$5.50",
      period: "per month",
      features: [
        "750 HWID-locked keys",
        "5 active panels",
        "3 hosting regions",
        "FFA script mode",
        "Discord webhook logs",
        "Priority support",
      ],
      highlighted: true,
    },
    {
      name: "Pro",
      price: "$12.00",
      period: "per month",
      features: [
        "1500 HWID-locked keys",
        "Unlimited panels",
        "3 hosting regions",
        "FFA script mode",
        "Discord webhook logs",
        "Priority support",
      ],
      highlighted: false,
    },
  ];

  return (
    <section id="pricing" className="px-6 py-32 lg:px-8 border-t border-white/5">
      <div className="mx-auto max-w-7xl">
        <div className="mb-20">
          <h2 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Infrastructure Pricing
          </h2>
        </div>

        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4 items-stretch">
          {plans.map((plan) => (
            <div
              key={plan.name}
              className={`rounded-xl p-8 flex flex-col ${
                plan.highlighted
                  ? "glass-card-no-hover border-primary/50 ring-1 ring-primary/20"
                  : "glass-card-no-hover"
              }`}
            >
              <div className="mb-6">
                <h3 className="text-lg font-medium text-foreground mb-2">{plan.name}</h3>
                <div className="flex items-baseline gap-1">
                  <span className="text-4xl font-bold text-foreground">{plan.price}</span>
                  <span className="text-sm text-muted-foreground">/ {plan.period}</span>
                </div>
              </div>
              
              <ul className="mb-8 flex-1 space-y-4">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-3">
                    <Check className="mt-1 h-4 w-4 shrink-0 text-primary" />
                    <span className="text-sm text-muted-foreground">{feature}</span>
                  </li>
                ))}
              </ul>

              <a href={DISCORD_INVITE_URL} className="block w-full mt-auto">
                <Button
                  className="w-full h-11"
                  variant={plan.highlighted ? "default" : "outline"}
                >
                  {plan.highlighted ? "Deploy Plus" : `Deploy ${plan.name}`}
                </Button>
              </a>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="px-6 py-12 lg:px-8 border-t border-white/5">
      <div className="mx-auto max-w-7xl flex flex-col items-center justify-between gap-6 sm:flex-row">
        <div className="flex items-center gap-3">
          <img src={logoAsset.url} alt="LuarGuard" className="h-8 w-auto rounded-md" />
        </div>
        <p className="text-sm text-muted-foreground">
          © {new Date().getFullYear()} LuarGuard. All rights reserved.
        </p>
      </div>
    </footer>
  );
}