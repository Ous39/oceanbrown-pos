import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { 
  Phone, 
  Mail, 
  MapPin, 
  Clock, 
  Package, 
  Truck, 
  Users, 
  Shield 
} from "lucide-react";
import jallowsLogo from "@assets/jallows-fruits_logo_1770217997132.png";

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-50 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="container mx-auto px-4">
          <div className="flex h-16 items-center justify-between">
            <div className="flex items-center gap-3">
  <img 
    src={jallowsLogo} 
    alt="Jallow's Fruits" 
    className="h-10 w-10 rounded-lg object-cover"
  />

  <div className="flex flex-col leading-tight">
    <span className="font-semibold text-lg">
      Jallow&apos;s Fruits
    </span>

    <span className="text-xs text-muted-foreground capitalize">
      Fresh Produce Importers & Distributors
    </span>
  </div>
</div>
            <div className="flex items-center gap-4">
              <a href="tel:+2202636118" className="hidden sm:flex items-center gap-2 text-sm text-muted-foreground">
                <Phone className="h-4 w-4" />
                +220 2636118
              </a>
              <Link href="/login">
                <Button data-testid="button-login">Login</Button>
              </Link>
            </div>
          </div>
        </div>
      </header>

      <main>
        <section className="relative py-20 md:py-32">
          <div className="absolute inset-0 bg-gradient-to-br from-primary/10 via-background to-background" />
          <div className="container relative mx-auto px-4">
            <div className="mx-auto max-w-3xl text-center">
              <h1 className="text-4xl font-bold tracking-tight sm:text-5xl md:text-6xl">
                Fresh Fruits for{" "}
                <span className="text-primary">The Gambia</span>
              </h1>
              <p className="mt-6 text-lg text-muted-foreground max-w-2xl mx-auto">
                Quality fruit imports for retail and wholesale customers. 
                From farm to table, we deliver freshness across the nation.
              </p>
              <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4">
                <Link href="/login">
                  <Button size="lg" className="w-full sm:w-auto" data-testid="button-get-started">
                    Get Started
                  </Button>
                </Link>
                <a href="#contact">
                  <Button variant="outline" size="lg" className="w-full sm:w-auto">
                    Contact Us
                  </Button>
                </a>
              </div>
            </div>
          </div>
        </section>

        <section className="py-16 border-y bg-card">
          <div className="container mx-auto px-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                  <Package className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">Quality Products</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Fresh fruits imported from premium sources worldwide
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                  <Truck className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">Fast Delivery</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Reliable distribution across The Gambia
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                  <Users className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">Retail & Wholesale</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Competitive pricing for all customer types
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                  <Shield className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">Trusted Partner</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Serving restaurants, hotels, and retailers
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="contact" className="py-20">
          <div className="container mx-auto px-4">
            <div className="mx-auto max-w-4xl">
              <h2 className="text-3xl font-bold text-center mb-12">Contact Us</h2>
              <div className="grid md:grid-cols-2 gap-8">
                <Card>
                  <CardContent className="p-6">
                    <h3 className="font-semibold text-lg mb-4 flex items-center gap-2">
                      <MapPin className="h-5 w-5 text-primary" />
                      Location & Hours
                    </h3>
                    <div className="space-y-4 text-sm">
                      <div>
                        <p className="font-medium">Address</p>
                        <p className="text-muted-foreground">
                          SereKunda, The Gambia
                        </p>
                      </div>
                      <div>
                        <p className="font-medium flex items-center gap-2">
                          <Clock className="h-4 w-4" />
                          Business Hours
                        </p>
                        <p className="text-muted-foreground">
                          Monday - Saturday: 8:00 AM - 6:00 PM
                        </p>
                        <p className="text-muted-foreground">
                          Sunday: 9:00 AM - 2:00 PM
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="p-6">
                    <h3 className="font-semibold text-lg mb-4 flex items-center gap-2">
                      <Phone className="h-5 w-5 text-primary" />
                      Contact Information
                    </h3>
                    <div className="space-y-4 text-sm">
                      <div>
                        <p className="font-medium">Phone Numbers</p>
                        <div className="space-y-1 text-muted-foreground">
                          <p>
                            <a href="tel:+2202636118" className="hover:text-primary">
                              +220 2636118 
                            </a>
                          </p>
                          <p>
                            <a href="tel:+2207053641" className="hover:text-primary">
                              +220 7053641
                            </a>
                          </p>
                        </div>
                      </div>
                      <div>
                        <p className="font-medium flex items-center gap-2">
                          <Mail className="h-4 w-4" />
                          Email
                        </p>
                        <p className="text-muted-foreground">
                          <a href="mailto:ousjallow39@gmail.com" className="hover:text-primary">
                            info.oceanbrown@gmail.com
                          </a>
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t py-8 bg-card">
        <div className="container mx-auto px-4">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4 text-sm text-muted-foreground">
            <p>&copy; 2026 Jallow's Fruits. All rights reserved.</p>
            <p>
              Powered by{" "}
              <a 
                href="mailto:ousjallow39@gmail.com" 
                className="text-primary hover:underline"
              >
                Jallow's Fruits Team
              </a>
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
