//! Mikroskopowy symulator ruchu drogowego oparty na modelu IDM
//! (Intelligent Driver Model, Treiber, Hennecke, Helbing 2000).
//!
//! Dwa scenariusze:
//! * `Ring`   – droga okrężna (pierścień). Klasyczny eksperyment Sugiyamy (2008):
//!              przy dużej gęstości z drobnego zaburzenia powstaje „korek znikąd”.
//! * `Signal` – odcinek prosty z sygnalizacją świetlną i dopływem pojazdów.
//!
//! W obu scenariuszach można dodać strefę ograniczenia prędkości (wąskie gardło).

use serde::{Deserialize, Serialize};

pub const VEH_LEN: f64 = 5.0; // długość pojazdu [m]

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Scenario {
    Ring,
    Signal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SimConfig {
    pub scenario: Scenario,
    /// długość drogi [m]
    pub road_length: f64,
    /// liczba pojazdów (tylko pierścień)
    pub vehicles: usize,
    /// prędkość pożądana [km/h]
    pub desired_speed_kmh: f64,
    /// czas następowania T [s]
    pub time_headway: f64,
    /// maksymalne przyspieszenie a [m/s²]
    pub max_accel: f64,
    /// komfortowe opóźnienie b [m/s²]
    pub comfort_decel: f64,
    /// minimalny odstęp s0 [m]
    pub min_gap: f64,
    /// rozrzut prędkości pożądanej między kierowcami [%]
    pub driver_spread_pct: f64,
    /// natężenie dopływu [poj/h] (tylko sygnalizacja)
    pub inflow_vph: f64,
    /// położenie linii zatrzymania [m]
    pub signal_pos: f64,
    /// długość cyklu [s]
    pub cycle_s: f64,
    /// czas zielony [s]
    pub green_s: f64,
    /// strefa ograniczenia prędkości (wąskie gardło)
    pub bottleneck_enabled: bool,
    pub bottleneck_start: f64,
    pub bottleneck_end: f64,
    pub bottleneck_speed_kmh: f64,
    /// ziarno generatora losowego
    pub seed: u64,
}

impl Default for SimConfig {
    fn default() -> Self {
        Self {
            scenario: Scenario::Ring,
            road_length: 1000.0,
            vehicles: 50,
            desired_speed_kmh: 50.0,
            time_headway: 1.5,
            max_accel: 0.7,
            comfort_decel: 1.5,
            min_gap: 2.0,
            driver_spread_pct: 10.0,
            inflow_vph: 900.0,
            signal_pos: 700.0,
            cycle_s: 90.0,
            green_s: 45.0,
            bottleneck_enabled: false,
            bottleneck_start: 400.0,
            bottleneck_end: 500.0,
            bottleneck_speed_kmh: 20.0,
            seed: 42,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Vehicle {
    pub id: u64,
    pub x: f64,
    pub v: f64,
    #[serde(skip)]
    pub v0: f64,
    #[serde(skip)]
    pub entered_at: f64,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    /// średnia prędkość [km/h]
    pub mean_speed_kmh: f64,
    /// gęstość [poj/km]
    pub density_vpkm: f64,
    /// natężenie q = k·v [poj/h]
    pub flow_vph: f64,
    /// pojazdy stojące lub prawie stojące (v < 5 km/h)
    pub stopped: usize,
    /// pojazdy, które przejechały detektor / opuściły odcinek
    pub throughput: u64,
    /// średni czas przejazdu odcinka [s] (sygnalizacja)
    pub mean_travel_time_s: f64,
    /// średnie opóźnienie względem jazdy swobodnej [s/poj] (sygnalizacja)
    pub mean_delay_s: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub t: f64,
    pub scenario: Scenario,
    pub road_length: f64,
    pub vehicles: Vec<Vehicle>,
    pub light_green: bool,
    pub signal_pos: f64,
    pub stats: Stats,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FdPoint {
    pub vehicles: usize,
    pub density_vpkm: f64,
    pub flow_vph: f64,
    pub mean_speed_kmh: f64,
}

/// Prosty, deterministyczny generator liczb losowych (xorshift64*).
#[derive(Debug, Clone)]
struct Rng(u64);
impl Rng {
    fn new(seed: u64) -> Self {
        Rng(seed.max(1).wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1)
    }
    fn next_f64(&mut self) -> f64 {
        let mut x = self.0;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.0 = x;
        ((x.wrapping_mul(0x2545_F491_4F6C_DD1D)) >> 11) as f64 / (1u64 << 53) as f64
    }
    /// liczba z przedziału [-1, 1]
    fn sym(&mut self) -> f64 {
        self.next_f64() * 2.0 - 1.0
    }
}

pub struct Simulation {
    pub cfg: SimConfig,
    pub t: f64,
    pub vehicles: Vec<Vehicle>,
    rng: Rng,
    next_id: u64,
    inflow_acc: f64,
    throughput: u64,
    travel_times: Vec<f64>,
}

impl Simulation {
    pub fn new(cfg: SimConfig) -> Self {
        let mut s = Simulation {
            rng: Rng::new(cfg.seed),
            cfg,
            t: 0.0,
            vehicles: Vec::new(),
            next_id: 0,
            inflow_acc: 0.0,
            throughput: 0,
            travel_times: Vec::new(),
        };
        s.sanitize();
        if s.cfg.scenario == Scenario::Ring {
            s.place_ring_vehicles();
        }
        s
    }

    fn sanitize(&mut self) {
        let c = &mut self.cfg;
        c.road_length = c.road_length.clamp(100.0, 20_000.0);
        c.desired_speed_kmh = c.desired_speed_kmh.clamp(5.0, 200.0);
        c.time_headway = c.time_headway.clamp(0.3, 5.0);
        c.max_accel = c.max_accel.clamp(0.1, 5.0);
        c.comfort_decel = c.comfort_decel.clamp(0.1, 9.0);
        c.min_gap = c.min_gap.clamp(0.0, 20.0);
        c.driver_spread_pct = c.driver_spread_pct.clamp(0.0, 50.0);
        c.cycle_s = c.cycle_s.clamp(10.0, 300.0);
        c.green_s = c.green_s.clamp(0.0, c.cycle_s);
        c.signal_pos = c.signal_pos.clamp(10.0, c.road_length - 10.0);
        let max_n = (c.road_length / (VEH_LEN + 0.5)) as usize;
        c.vehicles = c.vehicles.min(max_n);
    }

    fn driver_v0(&mut self) -> f64 {
        let base = self.cfg.desired_speed_kmh / 3.6;
        base * (1.0 + self.cfg.driver_spread_pct / 100.0 * self.rng.sym())
    }

    fn place_ring_vehicles(&mut self) {
        let n = self.cfg.vehicles;
        if n == 0 {
            return;
        }
        let spacing = self.cfg.road_length / n as f64;
        for i in 0..n {
            let v0 = self.driver_v0();
            // prędkość początkowa – równowagowa dla danego odstępu (z lekkim zaburzeniem)
            let gap = spacing - VEH_LEN;
            let v_eq = equilibrium_speed(gap, v0, &self.cfg);
            let jitter = 0.3 * self.rng.sym();
            let id = self.next_id;
            self.next_id += 1;
            self.vehicles.push(Vehicle {
                id,
                x: (i as f64 * spacing + jitter).rem_euclid(self.cfg.road_length),
                v: v_eq,
                v0,
                entered_at: 0.0,
            });
        }
        // zaburzenie: pierwszy pojazd gwałtownie zwalnia
        if let Some(v) = self.vehicles.first_mut() {
            v.v *= 0.3;
        }
    }

    pub fn light_green(&self) -> bool {
        if self.cfg.scenario != Scenario::Signal {
            return true;
        }
        self.t.rem_euclid(self.cfg.cycle_s) < self.cfg.green_s
    }

    fn local_v0(&self, veh: &Vehicle) -> f64 {
        let c = &self.cfg;
        if c.bottleneck_enabled && veh.x >= c.bottleneck_start && veh.x <= c.bottleneck_end {
            veh.v0.min(c.bottleneck_speed_kmh / 3.6)
        } else {
            veh.v0
        }
    }

    /// Wykonuje `steps` kroków o długości `dt` sekund.
    pub fn step_n(&mut self, steps: u32, dt: f64) {
        let dt = dt.clamp(0.01, 1.0);
        for _ in 0..steps {
            self.step(dt);
        }
    }

    pub fn step(&mut self, dt: f64) {
        match self.cfg.scenario {
            Scenario::Ring => self.step_ring(dt),
            Scenario::Signal => self.step_signal(dt),
        }
        self.t += dt;
    }

    fn step_ring(&mut self, dt: f64) {
        let n = self.vehicles.len();
        if n == 0 {
            return;
        }
        let l = self.cfg.road_length;
        self.vehicles
            .sort_by(|a, b| a.x.partial_cmp(&b.x).unwrap_or(std::cmp::Ordering::Equal));
        let accs: Vec<f64> = (0..n)
            .map(|i| {
                let me = &self.vehicles[i];
                let leader = &self.vehicles[(i + 1) % n];
                let mut gap = leader.x - me.x - VEH_LEN;
                if i + 1 == n {
                    gap += l;
                }
                if n == 1 {
                    gap = l - VEH_LEN;
                }
                idm_accel(me.v, self.local_v0(me), gap, me.v - leader.v, &self.cfg)
            })
            .collect();
        for (veh, acc) in self.vehicles.iter_mut().zip(accs) {
            let (dx, v) = ballistic(veh.v, acc, dt);
            let old = veh.x;
            veh.x = (veh.x + dx).rem_euclid(l);
            if veh.x < old {
                self.throughput += 1; // pojazd przejechał detektor w punkcie x = 0
            }
            veh.v = v;
        }
    }

    fn step_signal(&mut self, dt: f64) {
        let l = self.cfg.road_length;
        let stop = self.cfg.signal_pos;
        let green = self.light_green();
        // pojazdy posortowane malejąco: indeks 0 = najdalej z przodu
        self.vehicles
            .sort_by(|a, b| b.x.partial_cmp(&a.x).unwrap_or(std::cmp::Ordering::Equal));
        let n = self.vehicles.len();
        let accs: Vec<f64> = (0..n)
            .map(|i| {
                let me = &self.vehicles[i];
                let v0 = self.local_v0(me);
                // lider: poprzedni pojazd albo wolna droga
                let (mut gap, mut dv) = if i == 0 {
                    (1e6, 0.0)
                } else {
                    let ld = &self.vehicles[i - 1];
                    (ld.x - me.x - VEH_LEN, me.v - ld.v)
                };
                // czerwone światło działa jak stojąca przeszkoda na linii zatrzymania
                if !green && me.x < stop {
                    let dist = stop - me.x;
                    // kierowca, który nie zdąży bezpiecznie wyhamować, przejeżdża
                    let can_stop = dist > me.v * me.v / (2.0 * 4.0);
                    if can_stop && dist < gap + VEH_LEN {
                        gap = dist;
                        dv = me.v;
                    }
                }
                idm_accel(me.v, v0, gap, dv, &self.cfg)
            })
            .collect();
        for (veh, acc) in self.vehicles.iter_mut().zip(accs) {
            let (dx, v) = ballistic(veh.v, acc, dt);
            veh.x += dx;
            veh.v = v;
        }
        // opuszczenie odcinka
        let now = self.t + dt;
        let mut kept = Vec::with_capacity(self.vehicles.len());
        for v in self.vehicles.drain(..) {
            if v.x > l {
                self.throughput += 1;
                self.travel_times.push(now - v.entered_at);
            } else {
                kept.push(v);
            }
        }
        self.vehicles = kept;
        if self.travel_times.len() > 2000 {
            let drop = self.travel_times.len() - 2000;
            self.travel_times.drain(..drop);
        }
        // dopływ
        self.inflow_acc += self.cfg.inflow_vph / 3600.0 * dt;
        if self.inflow_acc >= 1.0 {
            let last_x = self.vehicles.last().map(|v| v.x).unwrap_or(f64::INFINITY);
            let last_v = self.vehicles.last().map(|v| v.v).unwrap_or(f64::INFINITY);
            let v0 = self.driver_v0();
            let v_in = v0.min(last_v);
            let needed = VEH_LEN + self.cfg.min_gap + v_in * self.cfg.time_headway * 0.8;
            if last_x >= needed {
                self.inflow_acc -= 1.0;
                let id = self.next_id;
                self.next_id += 1;
                self.vehicles.push(Vehicle { id, x: 0.0, v: v_in, v0, entered_at: now });
            } else if self.inflow_acc > 5.0 {
                // kolejka „wirtualna” przed wjazdem – ograniczamy, by nie rosła bez końca
                self.inflow_acc = 5.0;
            }
        }
    }

    pub fn stats(&self) -> Stats {
        let n = self.vehicles.len();
        let mean_v = if n > 0 {
            self.vehicles.iter().map(|v| v.v).sum::<f64>() / n as f64
        } else {
            0.0
        };
        let density = n as f64 / (self.cfg.road_length / 1000.0);
        let mean_tt = if self.travel_times.is_empty() {
            0.0
        } else {
            self.travel_times.iter().sum::<f64>() / self.travel_times.len() as f64
        };
        let free_tt = self.cfg.road_length / (self.cfg.desired_speed_kmh / 3.6);
        Stats {
            mean_speed_kmh: mean_v * 3.6,
            density_vpkm: density,
            flow_vph: density * mean_v * 3.6,
            stopped: self.vehicles.iter().filter(|v| v.v < 5.0 / 3.6).count(),
            throughput: self.throughput,
            mean_travel_time_s: mean_tt,
            mean_delay_s: if mean_tt > 0.0 { (mean_tt - free_tt).max(0.0) } else { 0.0 },
        }
    }

    pub fn snapshot(&self) -> Snapshot {
        Snapshot {
            t: self.t,
            scenario: self.cfg.scenario,
            road_length: self.cfg.road_length,
            vehicles: self.vehicles.clone(),
            light_green: self.light_green(),
            signal_pos: self.cfg.signal_pos,
            stats: self.stats(),
        }
    }
}

/// Przyspieszenie wg IDM.
pub fn idm_accel(v: f64, v0: f64, gap: f64, dv: f64, c: &SimConfig) -> f64 {
    let a = c.max_accel;
    let b = c.comfort_decel;
    let s_star = c.min_gap + (v * c.time_headway + v * dv / (2.0 * (a * b).sqrt())).max(0.0);
    let gap = gap.max(0.1);
    let free = if v0 > 0.0 { (v / v0).powi(4) } else { 1.0 };
    let acc = a * (1.0 - free - (s_star / gap).powi(2));
    acc.max(-9.0) // fizyczny limit hamowania
}

/// Aktualizacja balistyczna (Treiber & Kanagaraj 2015) z warunkiem v >= 0.
fn ballistic(v: f64, acc: f64, dt: f64) -> (f64, f64) {
    let v_new = v + acc * dt;
    if v_new < 0.0 {
        // pojazd zatrzymuje się w trakcie kroku
        let dx = if acc < 0.0 { -0.5 * v * v / acc } else { 0.0 };
        (dx.max(0.0), 0.0)
    } else {
        ((v * dt + 0.5 * acc * dt * dt).max(0.0), v_new)
    }
}

/// Prędkość równowagowa IDM dla danego odstępu (bisekcja).
pub fn equilibrium_speed(gap: f64, v0: f64, c: &SimConfig) -> f64 {
    let (mut lo, mut hi) = (0.0, v0);
    for _ in 0..60 {
        let mid = 0.5 * (lo + hi);
        if idm_accel(mid, v0, gap, 0.0, c) > 0.0 {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    0.5 * (lo + hi)
}

/// Wykres podstawowy (diagram fundamentalny): seria symulacji pierścienia
/// dla rosnącej liczby pojazdów; zwraca uśrednione k, q, v.
pub fn fundamental_diagram(
    base: &SimConfig,
    n_min: usize,
    n_max: usize,
    n_step: usize,
    warmup_s: f64,
    measure_s: f64,
) -> Vec<FdPoint> {
    let dt = 0.25;
    let step = n_step.max(1);
    let mut out = Vec::new();
    let mut n = n_min.max(1);
    while n <= n_max {
        let mut cfg = base.clone();
        cfg.scenario = Scenario::Ring;
        cfg.vehicles = n;
        let mut sim = Simulation::new(cfg);
        if sim.vehicles.len() < n {
            break;
        }
        sim.step_n((warmup_s / dt) as u32, dt);
        let samples = ((measure_s / dt) as u32).max(1);
        let (mut sk, mut sq, mut sv) = (0.0, 0.0, 0.0);
        for _ in 0..samples {
            sim.step(dt);
            let s = sim.stats();
            sk += s.density_vpkm;
            sq += s.flow_vph;
            sv += s.mean_speed_kmh;
        }
        let m = samples as f64;
        out.push(FdPoint {
            vehicles: n,
            density_vpkm: sk / m,
            flow_vph: sq / m,
            mean_speed_kmh: sv / m,
        });
        n += step;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn free_road_reaches_desired_speed() {
        let c = SimConfig { driver_spread_pct: 0.0, ..Default::default() };
        let mut v = 0.0;
        for _ in 0..2000 {
            let a = idm_accel(v, 50.0 / 3.6, 1e6, 0.0, &c);
            v = ballistic(v, a, 0.1).1;
        }
        assert!((v * 3.6 - 50.0).abs() < 1.0, "v = {}", v * 3.6);
    }

    #[test]
    fn ring_has_no_collisions_and_keeps_vehicles() {
        let cfg = SimConfig { vehicles: 60, ..Default::default() };
        let mut sim = Simulation::new(cfg);
        for _ in 0..4000 {
            sim.step(0.1);
            let mut xs: Vec<f64> = sim.vehicles.iter().map(|v| v.x).collect();
            xs.sort_by(|a, b| a.partial_cmp(b).unwrap());
            for w in xs.windows(2) {
                assert!(w[1] - w[0] >= VEH_LEN - 0.5, "kolizja przy t={}", sim.t);
            }
        }
        assert_eq!(sim.vehicles.len(), 60);
        assert!(sim.vehicles.iter().all(|v| v.v >= 0.0));
    }

    #[test]
    fn dense_ring_forms_stop_and_go_jam() {
        // gęstość ~ 60 poj/km: zaburzenie powinno urosnąć do fali zatrzymań
        let cfg = SimConfig { vehicles: 60, ..Default::default() };
        let mut sim = Simulation::new(cfg);
        sim.step_n(6000, 0.1);
        let s = sim.stats();
        let vmax = sim.vehicles.iter().map(|v| v.v).fold(0.0, f64::max) * 3.6;
        let vmin = sim.vehicles.iter().map(|v| v.v).fold(f64::MAX, f64::min) * 3.6;
        assert!(vmax - vmin > 10.0, "brak fali: vmin={vmin:.1} vmax={vmax:.1} {s:?}");
    }

    #[test]
    fn red_light_stops_traffic() {
        let cfg = SimConfig {
            scenario: Scenario::Signal,
            cycle_s: 200.0,
            green_s: 0.0,
            inflow_vph: 1200.0,
            ..Default::default()
        };
        let mut sim = Simulation::new(cfg);
        sim.step_n(1500, 0.1);
        let stop = sim.cfg.signal_pos;
        assert!(sim.vehicles.iter().all(|v| v.x <= stop + 0.01));
        assert!(sim.stats().stopped > 5);
        assert_eq!(sim.stats().throughput, 0);
    }

    #[test]
    fn green_light_lets_traffic_through() {
        let cfg = SimConfig { scenario: Scenario::Signal, green_s: 90.0, ..Default::default() };
        let mut sim = Simulation::new(cfg);
        sim.step_n(6000, 0.1);
        assert!(sim.stats().throughput > 100);
    }

    #[test]
    fn fundamental_diagram_has_capacity_peak() {
        let c = SimConfig { driver_spread_pct: 0.0, ..Default::default() };
        let fd = fundamental_diagram(&c, 5, 140, 15, 200.0, 100.0);
        let (imax, _) = fd
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.flow_vph.partial_cmp(&b.1.flow_vph).unwrap())
            .unwrap();
        assert!(imax > 0 && imax < fd.len() - 1, "maksimum q na brzegu: {fd:?}");
    }
}
