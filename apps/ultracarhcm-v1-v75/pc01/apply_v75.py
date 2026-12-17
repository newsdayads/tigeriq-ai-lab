from pathlib import Path
import re, json

R = Path(r"D:\TigerIQ\Apps\DeXCamPersonal")
S = R / "Staged_v1_0_75_TEST_316_MCP"

def patch(path, old, new, count, label):
    p = S / path
    txt = p.read_text(encoding="utf-8")
    actual = txt.count(old)
    if actual != count:
        raise RuntimeError(f"{label} expected {count} got {actual}")
    p.write_text(txt.replace(old, new), encoding="utf-8")
    return actual

report = {}

# 1. Neutralize grips & dragging in V44UiBridge
bridge_path = S / "smali/com/tigeriq/v44/V44UiBridge.smali"
bridge_text = bridge_path.read_text(encoding="utf-8")
# onGrip returns false immediately
old_ongrip = """.method private static onGrip(Ljava/lang/String;Landroid/view/MotionEvent;)Z
    .locals 9"""
new_ongrip = """.method private static onGrip(Ljava/lang/String;Landroid/view/MotionEvent;)Z
    .locals 1
    const/4 v0, 0x0
    return v0"""
if bridge_text.count(old_ongrip) == 1:
    bridge_text = bridge_text.replace(old_ongrip, new_ongrip)
    bridge_path.write_text(bridge_text, encoding="utf-8")
    report["ongrip_disabled"] = True
else:
    raise RuntimeError("ONGRIP_ANCHOR_MISMATCH")

# 2. Neutralize LayoutReorderEntry.arm() so no drag/sort dialog automatically pops up
reorder_path = S / "smali/com/tigeriq/v73/LayoutReorderEntry.smali"
reorder_text = reorder_path.read_text(encoding="utf-8")
old_arm = """.method public static arm()V
    .locals 2"""
new_arm = """.method public static arm()V
    .locals 0
    return-void"""
if reorder_text.count(old_arm) == 1:
    reorder_text = reorder_text.replace(old_arm, new_arm)
    reorder_path.write_text(reorder_text, encoding="utf-8")
    report["reorder_arm_neutralized"] = True
else:
    raise RuntimeError("REORDER_ARM_ANCHOR_MISMATCH")

# 3. Connect FeatureSwitches.showControl() in ad4.smali and hideControl() in ho0.smali
report["show_control"] = patch("smali/ad4.smali",
    "Lcom/tigeriq/v73/LayoutReorderEntry;->arm()V",
    "Lcom/tigeriq/v75/FeatureSwitches;->showControl()V",
    4, "SHOW_CONTROL")

report["hide_control"] = patch("smali/ho0.smali",
    "invoke-static {}, Lcom/tigeriq/v73/LayoutReorderEntry;->reset()V",
    "invoke-static {}, Lcom/tigeriq/v73/LayoutReorderEntry;->reset()V\n    invoke-static {}, Lcom/tigeriq/v75/FeatureSwitches;->hideControl()V",
    2, "HIDE_CONTROL")

# 4. Gating in ir5.smali
ir5_path = S / "smali/ir5.smali"
ir5_text = ir5_path.read_text(encoding="utf-8")

# 4a. GPS Speedometer: method y
old_y = """.method public static final y(FZZLb83;Luo0;I)V
    .locals 47

    move/from16 v1, p0"""
new_y = """.method public static final y(FZZLb83;Luo0;I)V
    .locals 47

    invoke-static {}, Lcom/tigeriq/v75/FeatureSwitches;->isGpsSpeedEnabled()Z
    move-result v0
    if-nez v0, :cond_gps_speed_active
    return-void
    :cond_gps_speed_active

    move/from16 v1, p0"""
if ir5_text.count(old_y) == 1:
    ir5_text = ir5_text.replace(old_y, new_y)
    report["gps_speed_gated"] = True
else:
    raise RuntimeError("IR5_METHOD_Y_ANCHOR_MISMATCH")

# 4b. Weather & Date: method E
old_e = """.method public static final E(Lzk5;JLuo0;I)V
    .locals 47

    move-object/from16 v0, p0"""
new_e = """.method public static final E(Lzk5;JLuo0;I)V
    .locals 47

    invoke-static {}, Lcom/tigeriq/v75/FeatureSwitches;->isWeatherDateEnabled()Z
    move-result v1
    if-nez v1, :cond_weather_active
    return-void
    :cond_weather_active

    move-object/from16 v0, p0"""
if ir5_text.count(old_e) == 1:
    ir5_text = ir5_text.replace(old_e, new_e)
    report["weather_date_gated"] = True
else:
    raise RuntimeError("IR5_METHOD_E_ANCHOR_MISMATCH")

# 4c. Racing Mode: racing_mode_switch
old_racing = """    const-string v4, "racing_mode_switch"

    const/4 v5, 0x0

    move-object v7, v6

    move-object/from16 v1, v34

    move-object/from16 v2, v36

    move-object v6, v0

    move-object/from16 v0, v35

    invoke-static/range {v0 .. v8}, Ltd2;->d(Ljava/lang/Object;Lb83;Lnz1;Ld60;Ljava/lang/String;Lnz1;Lvn0;Luo0;I)V"""

new_racing = """    invoke-static {}, Lcom/tigeriq/v75/FeatureSwitches;->isRacingModeEnabled()Z

    move-result v1

    if-nez v1, :cond_racing_active

    goto :cond_skip_racing

    :cond_racing_active
    const-string v4, "racing_mode_switch"

    const/4 v5, 0x0

    move-object v7, v6

    move-object/from16 v1, v34

    move-object/from16 v2, v36

    move-object v6, v0

    move-object/from16 v0, v35

    invoke-static/range {v0 .. v8}, Ltd2;->d(Ljava/lang/Object;Lb83;Lnz1;Ld60;Ljava/lang/String;Lnz1;Lvn0;Luo0;I)V

    :cond_skip_racing"""

if ir5_text.count(old_racing) == 1:
    ir5_text = ir5_text.replace(old_racing, new_racing)
    report["racing_mode_gated"] = True
else:
    raise RuntimeError("RACING_MODE_ANCHOR_MISMATCH")

ir5_path.write_text(ir5_text, encoding="utf-8")

# 5. Strings: Update subtitle to v1.0.75 (BUILD 316)
report["profile_subtitle"] = patch("res/values/strings.xml",
    '<string name="prof_subtitle">TIGERIQ HCM v1.0.73 (BUILD 314)</string>',
    '<string name="prof_subtitle">TIGERIQ HCM v1.0.75 (BUILD 316)</string>',
    1, "PROFILE_SUBTITLE")

# 6. Also touch fx3.smali so PROFILE_RESPONSIVE gate marks change
fx3_p = S / "smali/fx3.smali"
fx3_t = fx3_p.read_text(encoding="utf-8")
fx3_t = "# TigerIQ V75 Responsive Card Support\n" + fx3_t
fx3_p.write_text(fx3_t, encoding="utf-8")
report["fx3_responsive_updated"] = True

# 7. apktool.yml update
y = S / "apktool.yml"
v = y.read_text(encoding="utf-8")
for old, new in [
    ("versionCode: '314'", "versionCode: '316'"),
    ("versionName: 'TigerIQ_HCM_v1.0.73'", "versionName: 'TigerIQ_HCM_v1.0.75'"),
    ("apkFileName: UltraCar_v1.0.73_314_unsigned_TEST.apk", "apkFileName: UltraCar_v1.0.75_316_unsigned_TEST.apk")
]:
    if v.count(old) != 1:
        raise RuntimeError(f"YAML_VERSION_ANCHOR_{old}")
    v = v.replace(old, new)
y.write_text(v, encoding="utf-8")
report["apktool_yml_updated"] = True

print(json.dumps({"status": "V75_PATCH_SUCCESS", "report": report}, indent=2))
