// Wheel/steering rigs for the two Sculta cars in Island Drive, generated from
// their Car Design Studio rig_auto.json corner tables (tools/decimate-for-island.mjs
// in examples/driving-game). Order is FL, FR, RL, RR — the order the sample's
// Vehicle physics expects. spin = nodes that rotate with the wheel, still =
// nodes that steer with the corner but do not spin (brakes, uprights).
export interface CarRig { spin: string[]; spinExtra: string[][]; still: string[][]; steerWheel: string[] }
export const SCULTA_RIGS: Record<'gt' | 'concept', CarRig> = {
  "gt": {
    "spin": [
      "Tire_FL",
      "Tire_FR",
      "Tire_RL",
      "Tire_RR"
    ],
    "spinExtra": [
      [
        "Centre_Nut_FL",
        "Rim_Barrel_FL",
        "Rim_Bolts_FL",
        "Rim_Centre_FL"
      ],
      [
        "Centre_Nut_FR",
        "Rim_Barrel_FR",
        "Rim_Bolts_FR",
        "Rim_Centre_FR"
      ],
      [
        "Centre_Nut_RL",
        "Rim_Barrel_RL",
        "Rim_Bolts_RL",
        "Rim_Centre_RL"
      ],
      [
        "Centre_Nut_RR",
        "Rim_Barrel_RR",
        "Rim_Bolts_RR",
        "Rim_Centre_RR"
      ]
    ],
    "still": [
      [
        "Caliper_Bolts_FL",
        "Caliper_FL",
        "Upright_FL",
        "Brake_Disc_FL",
        "Disc_Hat_FL",
        "Disc_Vanes_FL",
        "Drive_Pins_FL"
      ],
      [
        "Caliper_Bolts_FR",
        "Caliper_FR",
        "Upright_FR",
        "Brake_Disc_FR",
        "Disc_Hat_FR",
        "Disc_Vanes_FR",
        "Drive_Pins_FR"
      ],
      [
        "Caliper_Bolts_RL",
        "Caliper_RL",
        "Upright_RL",
        "Brake_Disc_RL",
        "Disc_Hat_RL",
        "Disc_Vanes_RL",
        "Drive_Pins_RL"
      ],
      [
        "Caliper_Bolts_RR",
        "Caliper_RR",
        "Upright_RR",
        "Brake_Disc_RR",
        "Disc_Hat_RR",
        "Disc_Vanes_RR",
        "Drive_Pins_RR"
      ]
    ],
    "steerWheel": [
      "Steering_Rim",
      "Steering_Spokes",
      "Steering_Hub",
      "Steering_Mark"
    ]
  },
  "concept": {
    "spin": [
      "Wheel_FL",
      "Wheel_FR",
      "Wheel_RL",
      "Wheel_RR"
    ],
    "spinExtra": [
      [],
      [],
      [],
      []
    ],
    "still": [
      [
        "Caliper_FL",
        "Spindle_FL",
        "Upright_FL",
        "Lower_FL",
        "Wishbone_FL",
        "Brace_FL",
        "Upper_FL",
        "Damper_FL",
        "Damper_body_FL",
        "Piston_rod_FL",
        "AIR_bellows_FL",
        "Collar_low_FL",
        "Collar_top_FL",
        "Yoke_arm_FL",
        "Yoke_base_FL"
      ],
      [
        "Caliper_FR",
        "Spindle_FR",
        "Upright_FR",
        "Lower_FR",
        "Wishbone_FR",
        "Brace_FR",
        "Upper_FR",
        "Damper_FR",
        "Damper_body_FR",
        "Piston_rod_FR",
        "AIR_bellows_FR",
        "Collar_low_FR",
        "Collar_top_FR",
        "Yoke_arm_FR",
        "Yoke_base_FR"
      ],
      [
        "Caliper_RL",
        "Spindle_RL",
        "Upright_RL",
        "Lower_RL",
        "Wishbone_RL",
        "Brace_RL",
        "Upper_RL",
        "Damper_RL",
        "Damper_body_RL",
        "Piston_rod_RL",
        "AIR_bellows_RL",
        "Collar_low_RL",
        "Collar_top_RL",
        "Yoke_arm_RL",
        "Yoke_base_RL"
      ],
      [
        "Caliper_RR",
        "Spindle_RR",
        "Upright_RR",
        "Lower_RR",
        "Wishbone_RR",
        "Brace_RR",
        "Upper_RR",
        "Damper_RR",
        "Damper_body_RR",
        "Piston_rod_RR",
        "AIR_bellows_RR",
        "Collar_low_RR",
        "Collar_top_RR",
        "Yoke_arm_RR",
        "Yoke_base_RR"
      ]
    ],
    "steerWheel": [
      "Cabin_steering_rim",
      "Cabin_steering_hub",
      "Cabin_steering_trim1",
      "Cabin_steering_trim-1"
    ]
  }
};
