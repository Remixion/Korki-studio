//! Model transmisji komórkowej (Cell Transmission Model, Daganzo 1994/1995).
//!
//! Makroskopowy model ruchu: droga dzielona jest na komórki o długości dx = v_f·dt,
//! a przepływ między komórkami to min(popyt komórki poprzedniej, podaż komórki następnej).
//! Trójkątny wykres podstawowy: q(k) = min(v_f·k, Q, w·(k_j − k)).
//! Pozwala obserwować powstawanie i propagację fal uderzeniowych (np. za incydentem).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CtmConfig {
    /// długość odcinka [km]
    pub length_km: f64,
    /// liczba pasów
    pub lanes: f64,
    /// prędkość swobodna v_f [km/h]
    pub vf_kmh: f64,
    /// prędkość fali wstecznej w [km/h]
    pub w_kmh: f64,
    /// gęstość zatoru k_j [poj/km/pas]
    pub kj: f64,
    /// krok czasowy [s]
    pub dt_s: f64,
    /// czas symulacji [min]
    pub duration_min: f64,
    /// popyt bazowy [poj/h] (cały przekrój)
    pub demand_base: f64,
    /// popyt w szczycie [poj/h]
    pub demand_peak: f64,
    /// szczyt od / do [min]
    pub peak_from_min: f64,
    pub peak_to_min: f64,
    /// wąskie gardło / incydent: położenie [km], długość [km], przepustowość [% Q]
    pub bn_pos_km: f64,
    pub bn_len_km: f64,
    pub bn_capacity_pct: f64,
    /// czas trwania incydentu od / do [min]
    pub bn_from_min: f64,
    pub bn_to_min: f64,
}

impl Default for CtmConfig {
    fn default() -> Self {
        Self {
            length_km: 8.0,
            lanes: 2.0,
            vf_kmh: 90.0,
            w_kmh: 18.0,
            kj: 120.0,
            dt_s: 5.0,
            duration_min: 90.0,
            demand_base: 2400.0,
            demand_peak: 3300.0,
            peak_from_min: 10.0,
            peak_to_min: 50.0,
            bn_pos_km: 6.5,
            bn_len_km: 0.2,
            bn_capacity_pct: 50.0,
            bn_from_min: 20.0,
            bn_to_min: 40.0,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CtmResult {
    pub cells: usize,
    pub dx_km: f64,
    /// przepustowość pasa Q [poj/h/pas]
    pub capacity_lane: f64,
    /// gęstość krytyczna k_c [poj/km/pas]
    pub kc: f64,
    /// czas klatek [min]
    pub frame_times_min: Vec<f64>,
    /// gęstość [poj/km/pas] — klatki × komórki
    pub density: Vec<Vec<f64>>,
    /// natężenie na wyjściu w każdej klatce [poj/h]
    pub outflow: Vec<f64>,
    /// pojazdy w kolejce przed wjazdem (punktowej) w każdej klatce
    pub entry_queue: Vec<f64>,
    /// długość zatoru (komórki z k > k_c) w każdej klatce [km]
    pub jam_length_km: Vec<f64>,
    pub total_travel_time_vh: f64,
    pub free_travel_time_vh: f64,
    pub total_delay_vh: f64,
    pub max_jam_km: f64,
    pub max_entry_queue: f64,
    pub vehicles_out: f64,
}

pub fn run(c: &CtmConfig) -> Result<CtmResult, String> {
    let vf = c.vf_kmh.clamp(10.0, 200.0);
    let w = c.w_kmh.clamp(2.0, vf); // warunek stabilności: w <= v_f
    let kj = c.kj.clamp(50.0, 250.0);
    let lanes = c.lanes.clamp(1.0, 6.0);
    let dt_h = c.dt_s.clamp(1.0, 60.0) / 3600.0;
    let dx = vf * dt_h; // warunek CFL spełniony z równością
    let n = ((c.length_km.clamp(0.2, 50.0) / dx).round() as usize).clamp(3, 2000);
    let kc = w * kj / (vf + w);
    let q_lane = vf * kc; // przepustowość pasa
    let q_cap = q_lane * lanes; // przepustowość przekroju
    let steps = ((c.duration_min.clamp(1.0, 600.0) / 60.0) / dt_h).round() as usize;

    let bn_first = (c.bn_pos_km / dx).floor().max(0.0) as usize;
    let bn_last = ((c.bn_pos_km + c.bn_len_km.max(dx * 0.5)) / dx).ceil() as usize;
    let bn_factor = (c.bn_capacity_pct / 100.0).clamp(0.0, 1.0);

    // gęstości w komórkach liczone dla całego przekroju [poj/km]
    let kj_all = kj * lanes;
    let mut k = vec![0.0f64; n];
    // stan początkowy: ruch równowagowy dla popytu bazowego
    let k0 = (c.demand_base.min(q_cap) / vf).max(0.0);
    k.iter_mut().for_each(|x| *x = k0);

    let frame_every = (steps / 360).max(1);
    let mut res = CtmResult {
        cells: n,
        dx_km: dx,
        capacity_lane: q_lane,
        kc,
        frame_times_min: vec![],
        density: vec![],
        outflow: vec![],
        entry_queue: vec![],
        jam_length_km: vec![],
        total_travel_time_vh: 0.0,
        free_travel_time_vh: 0.0,
        total_delay_vh: 0.0,
        max_jam_km: 0.0,
        max_entry_queue: 0.0,
        vehicles_out: 0.0,
    };
    let mut queue = 0.0f64; // kolejka punktowa przed wjazdem [poj]
    let mut y = vec![0.0f64; n + 1]; // przepływy na granicach komórek [poj/h]

    for s in 0..steps {
        let t_min = s as f64 * dt_h * 60.0;
        let incident = t_min >= c.bn_from_min && t_min < c.bn_to_min;
        let cap = |i: usize| -> f64 {
            if incident && i >= bn_first && i < bn_last { q_cap * bn_factor } else { q_cap }
        };
        let send = |i: usize, k: &Vec<f64>| (vf * k[i]).min(cap(i));
        let recv = |i: usize, k: &Vec<f64>| cap(i).min(w * (kj_all - k[i]));

        // wjazd
        let demand = if t_min >= c.peak_from_min && t_min < c.peak_to_min { c.demand_peak } else { c.demand_base };
        let entry_send = demand + queue / dt_h; // popyt + rozładowanie kolejki
        y[0] = entry_send.min(recv(0, &k)).max(0.0);
        queue = (queue + (demand - y[0]) * dt_h).max(0.0);
        // granice wewnętrzne
        for i in 1..n {
            y[i] = send(i - 1, &k).min(recv(i, &k)).max(0.0);
        }
        // wyjazd: swobodny odpływ
        y[n] = send(n - 1, &k);

        for i in 0..n {
            k[i] = (k[i] + dt_h / dx * (y[i] - y[i + 1])).clamp(0.0, kj_all);
        }

        let veh_on_road: f64 = k.iter().sum::<f64>() * dx;
        res.total_travel_time_vh += (veh_on_road + queue) * dt_h;
        res.vehicles_out += y[n] * dt_h;
        let jam = k.iter().filter(|&&x| x / lanes > kc * 1.02).count() as f64 * dx;
        res.max_jam_km = res.max_jam_km.max(jam);
        res.max_entry_queue = res.max_entry_queue.max(queue);

        if s % frame_every == 0 || s + 1 == steps {
            res.frame_times_min.push(t_min);
            res.density.push(k.iter().map(|x| x / lanes).collect());
            res.outflow.push(y[n]);
            res.entry_queue.push(queue);
            res.jam_length_km.push(jam);
        }
    }
    // czas swobodny: każdy pojazd, który wjechał, przejechałby odcinek z v_f
    let veh_left_on_road: f64 = k.iter().sum::<f64>() * dx;
    res.free_travel_time_vh =
        (res.vehicles_out + veh_left_on_road) * (n as f64 * dx / vf);
    res.total_delay_vh = (res.total_travel_time_vh - res.free_travel_time_vh).max(0.0);
    Ok(res)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_incident_low_demand_stays_free() {
        let c = CtmConfig { demand_peak: 2000.0, demand_base: 2000.0, bn_capacity_pct: 100.0, ..Default::default() };
        let r = run(&c).unwrap();
        assert!(r.max_jam_km < 1e-9, "zator bez przyczyny: {}", r.max_jam_km);
        assert!(r.max_entry_queue < 1e-6);
    }

    #[test]
    fn incident_creates_backward_shockwave_and_dissolves() {
        let c = CtmConfig { duration_min: 150.0, ..Default::default() };
        let r = run(&c).unwrap();
        assert!(r.max_jam_km > 0.5, "zator za krótki: {}", r.max_jam_km);
        // po zakończeniu incydentu i szczytu zator znika
        assert!(*r.jam_length_km.last().unwrap() < 1e-9);
        assert!(r.total_delay_vh > 1.0);
    }

    #[test]
    fn conservation_of_vehicles() {
        let c = CtmConfig::default();
        let r = run(&c).unwrap();
        let dt_h = c.dt_s / 3600.0;
        let steps = ((c.duration_min / 60.0) / dt_h).round() as usize;
        let mut demand_total = 0.0;
        for s in 0..steps {
            let t = s as f64 * dt_h * 60.0;
            demand_total += if t >= c.peak_from_min && t < c.peak_to_min { c.demand_peak } else { c.demand_base } * dt_h;
        }
        let k0 = c.demand_base / c.vf_kmh;
        let initial = k0 * r.dx_km * r.cells as f64;
        let on_road: f64 = r.density.last().unwrap().iter().sum::<f64>() * c.lanes * r.dx_km;
        let balance = initial + demand_total - r.vehicles_out - on_road - r.entry_queue.last().unwrap();
        assert!(balance.abs() < 1e-6, "bilans pojazdów: {balance}");
    }
}
