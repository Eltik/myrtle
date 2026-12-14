use myrtle_gamedata_raw::tables::handbook::{OperatorBirthPlace, OperatorRace};

use crate::enrich::profile::*;

// `char_377_gdglow`'s basic-info section on three servers, 2026-10-06.
const EN: &str = "[Code Name] Goldenglow\n[Gender] Female\n[Combat Experience] None\n[Place of Birth] Victoria\n[Date of Birth] Jan 7\n[Race] Feline\n[Height] 159cm\n[Infection Status]\nConfirmed Infected by medical examination.";
const KR: &str = "[코드네임] 골든글로우\n[성별] 여\n[전투 경험] 없음\n[출신지] 빅토리아\n[생일] 1월 7일\n[종족] 필라인\n[신장] 159cm\n[광석병 감염 상황]\n의학 테스트 보고서 참고 결과 감염자로 확인.";
const JP: &str = "【コードネーム】ゴールデングロー\n【性別】女\n【戦闘経験】なし\n【出身地】ヴィクトリア\n【誕生日】1月7日\n【種族】フェリーン\n【身長】159cm\n【鉱石病感染状況】\nメディカルチェックの結果、感染者に認定。";

// Each CN name paired with the EN name the same operator carries, from both handbook tables, 2026-12-03.
const RACES: &[(&str, &str)] = &[
    ("沃尔珀", "Vulpo"),
    ("瓦伊凡", "Vouivre"),
    ("丰蹄", "Forte"),
    ("埃拉菲亚", "Elafia"),
    ("阿达克利斯", "Archosauria"),
    ("瑞柏巴", "Reproba"),
    ("安努拉", "Anura"),
    ("匹特拉姆", "Petram"),
    ("皮洛萨", "Pilosa"),
    ("塞拉托", "Cerato"),
    ("鲁珀", "Lupo"),
    ("菲林", "Feline"),
];

#[test]
fn cn_race_names_parse_to_the_en_race() {
    for (cn, en) in RACES {
        let from_cn = parse_basic_info(&format!("【种族】{cn}")).race;
        let from_en = parse_basic_info(&format!("[Race] {en}")).race;
        assert_ne!(from_en, OperatorRace::Unknown, "{en}");
        assert_eq!(from_cn, from_en, "{cn} should be {en}");
    }
}

#[test]
fn cn_vouivre_birthplace_parses_to_vouivre() {
    let info = parse_basic_info("【出身地】瓦伊凡");
    assert_eq!(info.place_of_birth, OperatorBirthPlace::Vouivre);
}

#[test]
fn unknown_labels_parse_to_nothing() {
    assert!(parse_basic_info(KR).code_name.is_empty());
    assert!(parse_basic_info(JP).code_name.is_empty());
}

#[test]
fn relabelled_text_keeps_the_targets_own_values() {
    let kr = parse_basic_info(&relabel(KR, EN).expect("same line count"));
    assert_eq!(kr.code_name, "골든글로우");
    assert_eq!(kr.date_of_birth, "1월 7일");
    assert_eq!(kr.height, "159cm");

    let jp = parse_basic_info(&relabel(JP, EN).expect("same line count"));
    assert_eq!(jp.code_name, "ゴールデングロー");
    assert_eq!(jp.combat_experience, "なし");
}

#[test]
fn a_line_count_mismatch_refuses_to_align() {
    assert!(relabel(KR, "[Code Name] Goldenglow\n[Gender] Female").is_none());
    assert!(relabel("[코드네임] 골든글로우", EN).is_none());
}

// `char_286_cast3`'s basic-info section, 2026-12-14: robots carry a release date, not a birthday.
#[test]
fn robot_release_date_reads_as_the_birthday() {
    let en = "[Model] Castle-3 \n[Gender Assignment] Male \n[Manufacturer] Raythean \n[Place of Production] Columbia \n[Date of Release] Dec. 10 \n[Height] 167cm ";
    assert_eq!(parse_basic_info(en).date_of_birth, "Dec. 10");
    let cn = "【型号】Castle-3\n【设定性别】男\n【制造商】雷神工业\n【产地】哥伦比亚\n【出厂日】12月10日\n【高度】167cm";
    assert_eq!(parse_basic_info(cn).date_of_birth, "12月10日");
}
