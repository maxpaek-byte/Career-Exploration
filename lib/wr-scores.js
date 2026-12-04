// lib/wr-scores.js
// Will Robots Take My Job? (https://willrobotstakemyjob.com/) 자동화 위험도 중 자주 고르는 직업만 골라 적어 둔 표.
// - 실서버(Vercel)에서는 이 사이트 자료를 받아 오는 요청이 끝나지 않고 중단돼서, 자주 쓰는 직업 점수는 여기 적어 둡니다.
// - 전체 자료를 다시 배포하지 않도록 필요한 직업만 넣고, 화면에는 항상 출처 링크를 함께 보여 줍니다.
// - 2026-12-04에 사이트의 CSV와 직업 페이지에서 확인한 값. 사이트 값이 바뀔 수 있어요.
// 형식: SOC 코드: [사이트의 직업명, 사이트 주소의 마지막 부분, 계산된 자동화 위험도 %]
export const WR_CHECKED_AT = '2026-12-04';
export const WR_STATIC = {
    '33-2011.00': ['Firefighters', 'firefighters', 9.8],
    '35-2014.00': ['Cooks, Restaurant', 'cooks-restaurant', 69.2],
    '35-1011.00': ['Chefs and Head Cooks', 'chefs-and-head-cooks', 28.7],
    '11-9013.00': ['Farmers, Ranchers, and Other Agricultural Managers', 'farmers-ranchers-and-other-agricultural-managers', 22.2],
    '23-1011.00': ['Lawyers', 'lawyers', 11.8],
    '23-1023.00': ['Judges, Magistrate Judges, and Magistrates', 'judges-magistrate-judges-and-magistrates', 6.8],
    '27-1013.00': ['Fine Artists, Including Painters, Sculptors, and Illustrators', 'fine-artists-including-painters-sculptors-and-illustrators', 37.2],
    '27-1024.00': ['Graphic Designers', 'graphic-designers', 33.7],
    '17-1011.00': ['Architects, Except Landscape and Naval', 'architects-except-landscape-and-naval', 18.6],
    '15-1251.00': ['Computer Programmers', 'computer-programmers', 35.8],
    '15-1252.00': ['Software Developers', 'software-developers', 26.6],
    '53-2011.00': ['Airline Pilots, Copilots, and Flight Engineers', 'airline-pilots-copilots-and-flight-engineers', 55.1],
    '49-3023.00': ['Automotive Service Technicians and Mechanics', 'automotive-service-technicians-and-mechanics', 53.3],
    '51-3011.00': ['Bakers', 'bakers', 65.3],
    '27-2021.00': ['Athletes and Sports Competitors', 'athletes-and-sports-competitors', 12.5],
    '27-3091.00': ['Interpreters and Translators', 'interpreters-and-translators', 27.2],
    '29-1215.00': ['Family Medicine Physicians', 'family-medicine-physicians', 11.7],
    '25-2021.00': ['Elementary School Teachers, Except Special Education', 'elementary-school-teachers-except-special-education', 12.0],
    '17-2011.00': ['Aerospace Engineers', 'aerospace-engineers', 12.2],
    '19-2031.00': ['Chemists', 'chemists', 23.7],
    '39-5012.00': ['Hairdressers, Hairstylists, and Cosmetologists', 'hairdressers-hairstylists-and-cosmetologists', 33.0],
    '33-3051.00': ["Police and Sheriff's Patrol Officers", 'police-and-sheriffs-patrol-officers', 15],
    '29-1141.00': ['Registered Nurses', 'registered-nurses', 9],
    '29-1051.00': ['Pharmacists', 'pharmacists', 25],
    '29-1131.00': ['Veterinarians', 'veterinarians', 15],
    '27-2042.00': ['Musicians and Singers', 'musicians-and-singers', 29],
    '27-3023.00': ['News Analysts, Reporters, and Journalists', 'news-analysts-reporters-and-journalists', 27],
    '27-3043.00': ['Writers and Authors', 'writers-and-authors', 40],
    '27-2012.00': ['Producers and Directors', 'producers-and-directors', 15],
    '15-1255.01': ['Video Game Designers', 'video-game-designers', 22]
};
