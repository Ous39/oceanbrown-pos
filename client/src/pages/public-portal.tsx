export default function JallowsFruitsPublicPortal() {
  const services = [
    {
      title: "Website Design & Development",
      description:
        "Modern business websites, landing pages, company profiles, and custom web solutions built to help brands stand out online.",
      icon: "💻",
    },
    {
      title: "Branding & Graphic Design",
      description:
        "Logo design, brand identity, flyers, posters, social media visuals, and clean designs that give your business a premium look.",
      icon: "🎨",
    },
    {
      title: "Digital Marketing",
      description:
        "Smart promotion strategies for Facebook, Instagram, TikTok, and other platforms to help businesses reach more customers.",
      icon: "📈",
    },
    {
      title: "Social Media Management",
      description:
        "Content planning, posting support, campaign setup, and creative direction for businesses that want stronger social presence.",
      icon: "📱",
    },
    {
      title: "Business Promotion Materials",
      description:
        "Professional adverts, promo banners, marketing copies, and brand materials tailored for small businesses and startups.",
      icon: "✨",
    },
    {
      title: "Creative Support for Growing Brands",
      description:
        "We help businesses launch, refresh, and improve their online presence with practical and affordable creative solutions.",
      icon: "🚀",
    },
  ];

  const portfolio = [
    {
      title: "Business Website Projects",
      category: "Web Design",
      description: "Modern responsive websites built for businesses that want a strong and trusted online presence.",
    },
    {
      title: "Social Media Campaign Visuals",
      category: "Digital Marketing",
      description: "Creative visuals and promotions designed to boost visibility and engagement across social platforms.",
    },
    {
      title: "Brand Identity & Flyers",
      category: "Branding",
      description: "Professional logos, flyers, posters, and promotional materials that give brands a polished look.",
    },
  ];

  const process = [
    "We understand your business and goals",
    "We plan the best creative direction",
    "We design and build your solution",
    "We refine, launch, and support your growth",
  ];

  const stats = [
    { label: "Creative Services", value: "6+" },
    { label: "Brand-Focused Approach", value: "100%" },
    { label: "Responsive Design", value: "All Devices" },
    { label: "Support for Startups", value: "Available" },
  ];

  return (
    <div className="min-h-screen bg-[#0b0f14] text-white">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0b0f14]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
          <div>
            <p className="text-xl font-bold tracking-wide text-[#c89b3c]">Jallow's Fruits</p>
            <p className="text-xs uppercase tracking-[0.3em] text-white/60">Creative Studio</p>
          </div>
          <nav className="hidden gap-8 text-sm text-white/80 md:flex">
            <a href="#services" className="transition hover:text-[#c89b3c]">Services</a>
            <a href="#portfolio" className="transition hover:text-[#c89b3c]">Portfolio</a>
            <a href="#about" className="transition hover:text-[#c89b3c]">About</a>
            <a href="#contact" className="transition hover:text-[#c89b3c]">Contact</a>
          </nav>
          <a
            href="#contact"
            className="rounded-full border border-[#c89b3c] px-5 py-2 text-sm font-medium text-[#c89b3c] transition hover:bg-[#c89b3c] hover:text-black"
          >
            Let’s Work
          </a>
        </div>
      </header>

      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(200,155,60,0.22),transparent_30%),radial-gradient(circle_at_bottom_left,rgba(255,255,255,0.06),transparent_30%)]" />
        <div className="relative mx-auto grid max-w-7xl gap-12 px-6 py-20 md:grid-cols-2 md:items-center md:py-28">
          <div>
            <p className="mb-4 inline-flex rounded-full border border-[#c89b3c]/40 bg-[#c89b3c]/10 px-4 py-1 text-sm text-[#f0c76e]">
              Creative solutions for modern brands
            </p>
            <h1 className="max-w-2xl text-4xl font-bold leading-tight md:text-6xl">
              Building brands that <span className="text-[#c89b3c]">look premium</span> and grow online.
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-8 text-white/75">
              Jallow's Fruits Creative Studio helps businesses grow through website design, branding, graphic design, digital marketing, and social media support.
            </p>
            <div className="mt-8 flex flex-wrap gap-4">
              <a
                href="#services"
                className="rounded-full bg-[#c89b3c] px-6 py-3 font-semibold text-black transition hover:scale-[1.02]"
              >
                Explore Services
              </a>
              <a
                href="#portfolio"
                className="rounded-full border border-white/15 px-6 py-3 font-semibold text-white transition hover:border-[#c89b3c] hover:text-[#c89b3c]"
              >
                View Our Work
              </a>
            </div>
          </div>

          <div className="grid gap-4">
            <div className="rounded-3xl border border-white/10 bg-white/5 p-6 shadow-2xl backdrop-blur">
              <div className="mb-6 flex items-center justify-between">
                <div>
                  <p className="text-sm text-white/50">Featured Studio Focus</p>
                  <h3 className="text-2xl font-semibold">Jallow's Fruits Creative Studio</h3>
                </div>
                <div className="rounded-2xl bg-[#c89b3c]/15 px-4 py-2 text-sm text-[#f0c76e]">Premium</div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                {stats.map((stat) => (
                  <div key={stat.label} className="rounded-2xl border border-white/10 bg-black/20 p-4">
                    <p className="text-2xl font-bold text-[#c89b3c]">{stat.value}</p>
                    <p className="mt-1 text-sm text-white/60">{stat.label}</p>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-3xl border border-white/10 bg-gradient-to-r from-[#c89b3c]/15 to-white/5 p-6 text-white/80">
              <p className="text-sm uppercase tracking-[0.25em] text-[#f0c76e]">Why choose us</p>
              <p className="mt-3 text-lg leading-8">
                We combine creativity, business thinking, and modern design to create work that looks good and delivers value.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section id="services" className="mx-auto max-w-7xl px-6 py-20">
        <div className="mb-12 max-w-2xl">
          <p className="text-sm font-semibold uppercase tracking-[0.3em] text-[#c89b3c]">Our Services</p>
          <h2 className="mt-3 text-3xl font-bold md:text-4xl">What we do for businesses and brands</h2>
          <p className="mt-4 text-white/70">
            From websites to marketing materials, we create practical and attractive solutions that help businesses grow.
          </p>
        </div>
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {services.map((service) => (
            <div
              key={service.title}
              className="group rounded-3xl border border-white/10 bg-white/5 p-6 transition hover:-translate-y-1 hover:border-[#c89b3c]/40 hover:bg-white/[0.07]"
            >
              <div className="mb-4 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[#c89b3c]/15 text-2xl">
                {service.icon}
              </div>
              <h3 className="text-xl font-semibold group-hover:text-[#c89b3c]">{service.title}</h3>
              <p className="mt-3 leading-7 text-white/65">{service.description}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="about" className="border-y border-white/10 bg-white/[0.03]">
        <div className="mx-auto grid max-w-7xl gap-12 px-6 py-20 md:grid-cols-2 md:items-center">
          <div className="rounded-[2rem] border border-white/10 bg-black/20 p-8">
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-[#c89b3c]">About Us</p>
            <h2 className="mt-4 text-3xl font-bold md:text-4xl">Creative, modern, and focused on results</h2>
            <p className="mt-5 leading-8 text-white/70">
              Jallow's Fruits Creative Studio is a modern digital agency built to help businesses look professional, attract customers, and grow with confidence. We work with startups, small businesses, and brands that want quality creative support.
            </p>
            <p className="mt-4 leading-8 text-white/70">
              Our goal is simple: turn ideas into clean, powerful digital experiences that create impact and build trust.
            </p>
          </div>

          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-[#c89b3c]">Our Process</p>
            <div className="mt-6 space-y-4">
              {process.map((step, index) => (
                <div key={step} className="flex gap-4 rounded-2xl border border-white/10 bg-white/5 p-5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#c89b3c] font-bold text-black">
                    {index + 1}
                  </div>
                  <p className="pt-2 text-white/80">{step}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section id="portfolio" className="mx-auto max-w-7xl px-6 py-20">
        <div className="mb-12 flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-[#c89b3c]">Portfolio Preview</p>
            <h2 className="mt-3 text-3xl font-bold md:text-4xl">Work style that matches modern brands</h2>
            <p className="mt-4 text-white/70">
              A preview of the type of creative work Jallow's Fruits Creative Studio can deliver for clients.
            </p>
          </div>
          <a href="#contact" className="text-sm font-semibold text-[#c89b3c] hover:underline">
            Start your project →
          </a>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          {portfolio.map((item, index) => (
            <div key={item.title} className="overflow-hidden rounded-[2rem] border border-white/10 bg-white/5">
              <div className="flex h-52 items-end bg-gradient-to-br from-[#c89b3c]/25 via-[#1a1f27] to-black p-6">
                <span className="rounded-full border border-white/10 bg-black/30 px-4 py-1 text-sm text-white/80">
                  0{index + 1}
                </span>
              </div>
              <div className="p-6">
                <p className="text-sm uppercase tracking-[0.25em] text-[#c89b3c]">{item.category}</p>
                <h3 className="mt-3 text-2xl font-semibold">{item.title}</h3>
                <p className="mt-3 leading-7 text-white/65">{item.description}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-6 pb-20">
        <div className="rounded-[2rem] border border-[#c89b3c]/20 bg-gradient-to-r from-[#c89b3c]/15 via-white/[0.03] to-white/[0.02] p-8 md:p-12">
          <div className="grid gap-8 md:grid-cols-2 md:items-center">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.3em] text-[#f0c76e]">Why brands trust us</p>
              <h2 className="mt-4 text-3xl font-bold">Simple process. Quality work. Real business value.</h2>
              <p className="mt-4 leading-8 text-white/75">
                We create professional digital experiences that help businesses show up better online, communicate clearly, and market with confidence.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-white/10 bg-black/20 p-5">Professional design direction</div>
              <div className="rounded-2xl border border-white/10 bg-black/20 p-5">Modern and responsive layouts</div>
              <div className="rounded-2xl border border-white/10 bg-black/20 p-5">Affordable creative support</div>
              <div className="rounded-2xl border border-white/10 bg-black/20 p-5">Built for growing businesses</div>
            </div>
          </div>
        </div>
      </section>

      <section id="contact" className="border-t border-white/10 bg-black/30">
        <div className="mx-auto grid max-w-7xl gap-10 px-6 py-20 md:grid-cols-2">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-[#c89b3c]">Contact Us</p>
            <h2 className="mt-4 text-3xl font-bold md:text-4xl">Let’s build something creative for your business</h2>
            <p className="mt-5 max-w-xl leading-8 text-white/70">
              Need a website, flyer, logo, social media content, or digital marketing support? Reach out and let’s bring your idea to life.
            </p>
            <div className="mt-8 space-y-4 text-white/75">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <p className="text-sm text-white/50">Studio Name</p>
                <p className="mt-1 text-lg font-semibold">Jallow's Fruits Creative Studio</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <p className="text-sm text-white/50">Main Focus</p>
                <p className="mt-1 text-lg font-semibold">Web Design, Branding, Digital Marketing & Creative Support</p>
              </div>
            </div>
          </div>

          <form className="rounded-[2rem] border border-white/10 bg-white/5 p-6 md:p-8">
            <div className="grid gap-5">
              <div>
                <label className="mb-2 block text-sm text-white/70">Full Name</label>
                <input
                  type="text"
                  placeholder="Enter your name"
                  className="w-full rounded-2xl border border-white/10 bg-black/20 px-4 py-3 outline-none transition focus:border-[#c89b3c]"
                />
              </div>
              <div>
                <label className="mb-2 block text-sm text-white/70">Email Address</label>
                <input
                  type="email"
                  placeholder="Enter your email"
                  className="w-full rounded-2xl border border-white/10 bg-black/20 px-4 py-3 outline-none transition focus:border-[#c89b3c]"
                />
              </div>
              <div>
                <label className="mb-2 block text-sm text-white/70">Service Needed</label>
                <select className="w-full rounded-2xl border border-white/10 bg-black/20 px-4 py-3 outline-none transition focus:border-[#c89b3c]">
                  <option>Website Design</option>
                  <option>Branding & Graphic Design</option>
                  <option>Digital Marketing</option>
                  <option>Social Media Management</option>
                  <option>Other Creative Support</option>
                </select>
              </div>
              <div>
                <label className="mb-2 block text-sm text-white/70">Project Details</label>
                <textarea
                  rows={5}
                  placeholder="Tell us about your project"
                  className="w-full rounded-2xl border border-white/10 bg-black/20 px-4 py-3 outline-none transition focus:border-[#c89b3c]"
                />
              </div>
              <button
                type="button"
                className="rounded-2xl bg-[#c89b3c] px-6 py-3 font-semibold text-black transition hover:scale-[1.01]"
              >
                Send Inquiry
              </button>
            </div>
          </form>
        </div>
      </section>

      <footer className="border-t border-white/10 px-6 py-8 text-center text-sm text-white/50">
        <p>© 2026 Jallow's Fruits Creative Studio. All rights reserved.</p>
      </footer>
    </div>
  );
}
