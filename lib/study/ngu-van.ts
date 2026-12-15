import type { SubjectStudy } from '@/lib/study-types';

export const nguVanSubject: SubjectStudy = {
  id: 'ngu-van',
  name: 'Ngữ văn 6',
  shortName: 'Ngữ văn',
  icon: '📖',
  accent: '#db2777',
  accentSoft: '#fdebf3',
  examSchedule: 'Thứ 3, 29/12 • 90 phút',
  scope: 'Truyện kể, Thơ lục bát, Thực hành Tiếng Việt, Viết đoạn cảm xúc thơ & Tả cảnh sinh hoạt',
  knowledge: [
    {
      id: 'nv-truyen-tho',
      title: '1. Kiến thức Đọc hiểu: Truyện kể & Thơ lục bát',
      points: [
        {
          id: 'nv-1',
          text: '[[Truyện kể]]: nắm [[cốt truyện, nhân vật, ngôi kể]] (ngôi thứ nhất xưng [[tôi]], ngôi thứ ba người kể giấu mình), miêu tả nhân vật qua ngoại hình, hành động, ngôn ngữ, nội tâm.',
        },
        {
          id: 'nv-2',
          text: '[[Thơ lục bát]]: gồm cặp câu [[6 tiếng (lục)]] và [[8 tiếng (bát)]] luân phiên; tiếng thứ [[6 câu lục]] vần với tiếng thứ [[6 câu bát]]; tiếng thứ [[8 câu bát]] vần với tiếng thứ [[6 câu lục tiếp theo]].',
          note: 'Nhịp thơ lục bát thường là [[nhịp chẵn]] (2/2/2, 2/4, 4/4), thanh bằng – trắc hài hòa (tiếng 2, 6, 8 thanh bằng; tiếng 4 thanh trắc).',
        },
      ],
    },
    {
      id: 'nv-tieng-viet',
      title: '2. Thực hành Tiếng Việt: Từ loại, Cụm từ & Biện pháp tu từ',
      points: [
        {
          id: 'nv-3',
          text: '[[Từ đơn]] (1 tiếng) vs [[Từ phức]] (≥ 2 tiếng: [[từ ghép]] có quan hệ nghĩa, [[từ láy]] có quan hệ âm/vần như lấp lánh, rì rào).',
        },
        {
          id: 'nv-4',
          text: '[[Từ đồng âm]]: phát âm giống nhau nhưng nghĩa [[khác hẳn nhau]] (VD: con đường / cân đường). [[Từ đa nghĩa]]: có 1 nghĩa gốc và các nghĩa chuyển có [[mối liên hệ]] (VD: mũi người / mũi thuyền).',
        },
        {
          id: 'nv-5',
          text: '[[Cụm danh từ]] (trung tâm là danh từ), [[Cụm động từ]] (trung tâm là động từ, VD: [[chở nặng chuyến đò gian nan]]), [[Cụm tính từ]] (trung tâm là tính từ) → giúp [[mở rộng thành phần chính]], diễn đạt cụ thể, sinh động hơn.',
        },
        {
          id: 'nv-6',
          text: 'Cách nêu tác dụng [[biện pháp tu từ]] ([[so sánh, nhân hóa, ẩn dụ, hoán dụ]]): 1) Gọi tên + chỉ ra từ ngữ; 2) Tác dụng [[nghệ thuật]] (tăng sức gợi hình, gợi cảm, sinh động); 3) Tác dụng [[nội dung]] (nhấn mạnh điều gì, thể hiện tình cảm gì).',
        },
      ],
    },
    {
      id: 'nv-viet',
      title: '3. Kỹ năng Làm văn (2 dạng trọng tâm)',
      points: [
        {
          id: 'nv-7',
          text: '[[Viết đoạn văn cảm xúc về bài thơ (8–10 câu)]]: 1) [[Mở đoạn]]: giới thiệu tên bài thơ, tác giả và cảm xúc chung; 2) [[Thân đoạn]]: nêu hình ảnh, từ ngữ, biện pháp tu từ đặc sắc và cảm nhận; 3) [[Kết đoạn]]: khẳng định ý nghĩa, bài học cho bản thân.',
          note: 'Nhớ hình thức [[một đoạn văn]] (viết hoa lùi đầu dòng, KHÔNG xuống dòng giữa chừng!).',
        },
        {
          id: 'nv-8',
          text: '[[Viết bài văn tả cảnh sinh hoạt]] (VD: giờ ra chơi, phiên chợ, bữa cơm gia đình): đủ 3 phần [[Mở bài – Thân bài – Kết bài]]; tả bao quát rồi tả chi tiết [[con người, hoạt động, âm thanh, màu sắc]] theo trình tự thời gian/không gian kết hợp cảm xúc.',
        },
      ],
    },
  ],
  sampleExam: {
    id: 'ngu-van-sample',
    title: 'Đề minh họa cuối học kì I – Ngữ văn 6',
    subtitle: 'Trích nguyên bản Đề minh họa Ngữ văn 6 (Đọc hiểu bài thơ “Ngày của cha” + Viết).',
    durationMinutes: 90,
    sourceLabel: 'Đề minh họa trong đề cương',
    questions: [
      {
        kind: 'essay',
        id: 'nv-s-1',
        prompt: 'Câu 1 (Đọc hiểu): Xác định thể thơ của văn bản “Ngày của cha” và nêu ngắn gọn dấu hiệu nhận biết.',
        passage: {
          title: 'NGÀY CỦA CHA (Phan Thanh Tùng)',
          content:
            'Bao nhiêu khổ nhọc cam go\nĐời cha chở nặng chuyến đò gian nan!\nNhưng chưa một tiếng thở than\nMong cho con khỏe, con ngoan vui rồi\nCha như biển rộng mây trời\nBao la nghĩa nặng đời đời con mang!',
        },
        points: 1,
        hint: 'Đếm số tiếng từng dòng (6 – 8 – 6 – 8...).',
        sampleAnswer:
          '- Thể thơ: [[Thơ lục bát]].\n- Dấu hiệu nhận biết: Các dòng thơ sắp xếp theo từng cặp [[một dòng 6 tiếng (lục)]] và [[một dòng 8 tiếng (bát)]] luân phiên, gieo vần lưng ở tiếng thứ 6 (go – đò, than – ngoan, trời – đời).',
        rubric: [
          { label: 'Xác định đúng thể thơ lục bát', weight: 1, keywords: ['luc bat'] },
          { label: 'Nêu dấu hiệu nhận biết (6 tiếng – 8 tiếng, gieo vần)', weight: 0.5, keywords: ['6 tieng|sau tieng', '8 tieng|tam tieng'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-s-2',
        prompt: 'Câu 2 (Đọc hiểu): Tìm cụm động từ trong câu thơ: “Đời cha chở nặng chuyến đò gian nan!” và chỉ ra động từ trung tâm.',
        points: 1,
        hint: 'Động từ chính là "chở", kèm phần phụ sau bổ sung ý nghĩa.',
        sampleAnswer:
          '- Cụm động từ: [[“chở nặng chuyến đò gian nan”]].\n- Động từ trung tâm: [[“chở”]].',
        rubric: [
          { label: 'Tìm đúng cụm động từ: chở nặng chuyến đò gian nan', weight: 1, keywords: ['cho nang chuyen do gian nan'] },
          { label: 'Xác định động từ trung tâm: chở', weight: 0.5, keywords: ['cho'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-s-3',
        prompt:
          'Câu 3 (Đọc hiểu): Chỉ ra và phân tích tác dụng của biện pháp tu từ so sánh trong hai câu thơ:\n“Cha như biển rộng mây trời\nBao la nghĩa nặng đời đời con mang!”',
        points: 1,
        hint: 'Chỉ ra: so sánh "Cha" với "biển rộng mây trời" (từ so sánh "như"). Tác dụng: tăng gợi hình/gợi cảm + nhấn mạnh công ơn bao la, tình yêu thương vĩ đại của cha và lòng biết ơn của con.',
        sampleAnswer:
          '- Biện pháp [[so sánh]]: so sánh [[“Cha”]] với [[“biển rộng mây trời”]] qua từ so sánh [[“như”]].\n- Tác dụng:\n  + Giúp câu thơ [[sinh động, giàu hình ảnh, giàu sức gợi cảm]].\n  + Nhấn mạnh [[công lao to lớn, tình yêu thương bao la, vĩ đại]] của người cha dành cho con và thể hiện [[lòng biết ơn sâu sắc, sự kính trọng]] của người con.',
        rubric: [
          { label: 'Chỉ ra đúng hình ảnh so sánh: Cha như biển rộng mây trời', weight: 1, keywords: ['cha', 'bien rong may troi', 'nhu'] },
          { label: 'Tác dụng nghệ thuật: sinh động, gợi hình, gợi cảm', weight: 0.5, keywords: ['sinh dong|goi hinh|goi cam'] },
          { label: 'Tác dụng nội dung: công lao bao la/tình yêu thương của cha & lòng biết ơn của con', weight: 1, keywords: ['cong lao|cong on|bao la|to lon|yeu thuong', 'biet on|kinh trong'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-s-4',
        prompt: 'Câu 4 (Đọc hiểu): Qua nội dung bài thơ “Ngày của cha”, em nhận thấy mình cần làm gì để thể hiện tình yêu thương và lòng biết ơn đối với cha của mình?',
        points: 1,
        hint: 'Nêu 3–4 việc làm cụ thể: chăm ngoan học giỏi, lễ phép vâng lời, phụ giúp việc nhà, quan tâm hỏi thăm sức khỏe cha...',
        sampleAnswer:
          'Để thể hiện tình yêu thương và lòng biết ơn với cha, em cần:\n- [[Chăm ngoan, cố gắng học tập tốt]] để cha vui lòng.\n- [[Lễ phép, kính trọng, vâng lời]] cha mẹ.\n- [[Quan tâm, chia sẻ]], hỏi thăm sức khỏe và [[phụ giúp việc nhà]] vừa sức để cha đỡ vất vả.\n- Sống [[hiếu thảo]], biết nói lời cảm ơn và yêu thương cha mỗi ngày.',
        rubric: [
          { label: 'Chăm ngoan, học tập tốt để cha vui lòng', weight: 1, keywords: ['hoc tap|cham ngoan|hoc gioi'] },
          { label: 'Lễ phép, kính trọng, hiếu thảo, vâng lời', weight: 1, keywords: ['le phep|kinh trong|hieu thao|vang loi'] },
          { label: 'Quan tâm, chăm sóc, phụ giúp việc nhà đỡ đần cha', weight: 1, keywords: ['quan tam|phu giup|viec nha|cham soc|chia se'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-s-5',
        prompt: 'Câu 1 (Viết – 2,0 điểm): Viết một đoạn văn ngắn (8–10 câu) thể hiện cảm xúc của em về bài thơ “Ngày của cha” của tác giả Phan Thanh Tùng.',
        points: 2,
        hint: 'Viết 1 đoạn văn liền mạch (8–10 câu): Giới thiệu bài thơ + tác giả → Phân tích nỗi vất vả âm thầm của cha (“chuyến đò gian nan”, không thở than) → Phân tích hình ảnh so sánh “biển rộng mây trời” → Tình cảm biết ơn, yêu thương của em.',
        sampleAnswer:
          'Bài thơ [[“Ngày của cha”]] của tác giả [[Phan Thanh Tùng]] đã để lại trong em nhiều [[cảm xúc sâu sắc và xúc động]] về tình phụ tử thiêng liêng. Bằng [[thể thơ lục bát]] giản dị, ngọt ngào, tác giả đã khắc họa hình ảnh người cha [[tảo tần, vất vả]] qua hình ảnh ẩn dụ “chở nặng chuyến đò gian nan”. Dù cuộc đời nhiều khổ nhọc cam go, cha vẫn lặng lẽ hi sinh, [[chưa một tiếng thở than]], chỉ mong con được khỏe mạnh và ngoan ngoãn. Em ấn tượng nhất với [[biện pháp so sánh]] “Cha như biển rộng mây trời”, qua đó gợi lên [[công lao to lớn, bao la]] không gì đong đếm được của cha. Hai câu cuối như lời nhắc nhở thiết tha về [[lòng biết ơn]] mà mỗi người con cần ghi nhớ suốt đời. Đọc xong bài thơ, em càng [[yêu thương và kính trọng]] cha mình hơn, đồng thời tự nhủ sẽ chăm ngoan, học giỏi và hiếu thảo để không phụ công ơn sinh thành của cha.',
        rubric: [
          { label: 'Giới thiệu tên bài thơ “Ngày của cha” và tác giả Phan Thanh Tùng', weight: 0.75, keywords: ['ngay cua cha', 'phan thanh tung'] },
          { label: 'Nêu được cảm xúc chung (xúc động, yêu thương, biết ơn) & thể thơ lục bát', weight: 0.75, keywords: ['xuc dong|cam xuc|yeu thuong|biet on', 'luc bat'] },
          { label: 'Phân tích hình ảnh cha vất vả, hi sinh (“chuyến đò gian nan”, không thở than)', weight: 1, keywords: ['chuyen do|vat va|hi sinh|kho nhoc|tho than'] },
          { label: 'Nhận xét hình ảnh so sánh “biển rộng mây trời” & rút ra bài học/tình cảm bản thân', weight: 1, keywords: ['so sanh|bien rong may troi', 'hieu thao|hoc gioi|cham ngoan|kinh trong'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-s-6',
        prompt:
          'Câu 2 (Viết – 4,0 điểm): Hãy lập dàn ý hoặc viết bài văn ngắn tả lại một giờ ra chơi có ý nghĩa nhất đối với em.',
        points: 4,
        hint: 'Đủ 3 phần: Mở bài (giới thiệu giờ ra chơi ấn tượng), Thân bài (tiếng trống báo hiệu → cảnh sân trường náo nhiệt → các hoạt động/trò chơi đá cầu, nhảy dây, trò chuyện... → khoảnh khắc ý nghĩa nhất), Kết bài (tiếng trống vào lớp & cảm xúc của em).',
        sampleAnswer:
          '- [[Mở bài]]: Giới thiệu [[giờ ra chơi]] đáng nhớ nhất ở sân trường (thời gian, thời tiết, cảm xúc háo hức).\n- [[Thân bài]]:\n  + [[Tả bao quát]]: Tiếng trống [[“tùng, tùng, tùng”]] vang lên, học sinh từ các lớp ùa ra như đàn chim vỡ tổ, sân trường bừng lên [[âm thanh, tiếng cười nói rộn rã]].\n  + [[Tả chi tiết các hoạt động]]: Dưới gốc bàng/phượng, nhóm bạn chơi [[đá cầu, nhảy dây, đuổi bắt]]; góc ghế đá có nhóm ngồi [[đọc sách, trò chuyện]]; ánh nắng vàng nhẹ xuyên qua kẽ lá.\n  + [[Điểm nhấn ý nghĩa]]: Kể khoảnh khắc gắn kết cùng bạn bè (cùng chơi một trận kéo co/đá cầu hoặc giúp đỡ bạn bị ngã) giúp em cảm nhận [[tình bạn đẹp]].\n- [[Kết bài]]: Tiếng trống báo hiệu vào tiết học mới vang lên, sân trường dần yên ắng; nêu [[cảm xúc yêu quý mái trường, bạn bè]] và những kỉ niệm tuổi học trò.',
        rubric: [
          { label: 'Có Mở bài giới thiệu giờ ra chơi và khung cảnh/thời gian', weight: 1, keywords: ['gio ra choi', 'san truong|lop|truong'] },
          { label: 'Tả được âm thanh, không khí chung (tiếng trống, tiếng cười nói, học sinh ùa ra)', weight: 1, keywords: ['tieng trong|trong', 'cuoi noi|on ao|nao nhiet|ua ra|dong vui'] },
          { label: 'Tả cụ thể hoạt động/trò chơi của học sinh (đá cầu, nhảy dây, đọc sách, trò chuyện...)', weight: 1.5, keywords: ['da cau|nhay day|duoi bat|bong da|doc sach|tro chuyen|choi'] },
          { label: 'Nêu được cảm xúc, ý nghĩa gắn bó với bạn bè, mái trường ở phần kết', weight: 1, keywords: ['cam xuc|vui|ky niem|ki niem|tinh ban|yeu quy|tuoi hoc tro'] },
        ],
      },
    ],
  },
  practiceExams: [
    {
      id: 'ngu-van-p1',
      title: 'Đề luyện tập mới số 1 – Ngữ văn 6',
      subtitle: 'Trắc nghiệm Thực hành Tiếng Việt & Lý thuyết Đọc hiểu + Tự luận ngắn có giải thích chi tiết.',
      durationMinutes: 45,
      sourceLabel: 'Đề luyện tập mới #1',
      questions: [
        {
          kind: 'mcq',
          id: 'nv-p1-1',
          prompt: 'Trong truyện kể, dấu hiệu nhận biết người kể chuyện ngôi thứ nhất là gì?',
          options: [
            'Người kể giấu mình, gọi nhân vật bằng tên riêng.',
            'Người kể xưng “tôi” (hoặc “chúng tôi”) và trực tiếp kể điều mình chứng kiến, trải qua.',
            'Câu chuyện không có nhân vật chính.',
            'Truyện được viết theo thể thơ lục bát.',
          ],
          answerIndex: 1,
          points: 0.75,
          explanation: 'Ngôi thứ nhất xưng “tôi” trực tiếp kể chuyện; còn ngôi thứ ba là người kể giấu mình.',
        },
        {
          kind: 'mcq',
          id: 'nv-p1-2',
          prompt: 'Từ nào sau đây là từ láy?',
          options: ['Bàn ghế.', 'Học tập.', 'Lấp lánh.', 'Quần áo.'],
          answerIndex: 2,
          points: 0.75,
          explanation: '“Lấp lánh” lặp lại phụ âm đầu l- nên là từ láy; còn bàn ghế, học tập, quần áo là từ ghép.',
        },
        {
          kind: 'mcq',
          id: 'nv-p1-3',
          prompt: 'Cặp từ “chín” trong “lúa đã chín” và “số chín” là hiện tượng ngôn ngữ nào?',
          options: ['Từ đa nghĩa.', 'Từ đồng âm.', 'Từ láy.', 'Từ trái nghĩa.'],
          answerIndex: 1,
          points: 0.75,
          explanation: 'Hai nghĩa của “chín” (trạng thái quả/lúa và con số 9) hoàn toàn không liên quan nhau nên là từ đồng âm.',
        },
        {
          kind: 'mcq',
          id: 'nv-p1-4',
          prompt: 'Cặp từ “mũi” trong “cái mũi” và “mũi thuyền” là hiện tượng nào?',
          options: ['Từ đồng âm.', 'Từ đa nghĩa.', 'Từ đồng nghĩa.', 'Từ láy.'],
          answerIndex: 1,
          points: 0.75,
          explanation: '“Mũi thuyền” chuyển nghĩa từ “mũi” (bộ phận nhô ra phía trước) nên đây là từ đa nghĩa.',
        },
        {
          kind: 'mcq',
          id: 'nv-p1-5',
          prompt: 'Câu thơ “Mặt trời xuống biển như hòn lửa / Sóng đã cài then, đêm sập cửa” sử dụng biện pháp tu từ nào?',
          options: [
            'Chỉ có so sánh.',
            'Chỉ có nhân hóa.',
            'Cả so sánh và nhân hóa.',
            'Chỉ có điệp ngữ.',
          ],
          answerIndex: 2,
          points: 0.75,
          explanation: '“như hòn lửa” là so sánh; còn “sóng cài then, đêm sập cửa” gán hành động con người cho thiên nhiên là nhân hóa.',
        },
        {
          kind: 'mcq',
          id: 'nv-p1-6',
          prompt: 'Trong câu “Những bông hoa cúc vàng rực đang nở rộ”, cụm từ “những bông hoa cúc vàng rực” thuộc loại cụm từ nào?',
          options: ['Cụm danh từ.', 'Cụm động từ.', 'Cụm tính từ.', 'Từ ghép.'],
          answerIndex: 0,
          points: 0.75,
          explanation: 'Thành tố trung tâm là danh từ “bông hoa cúc”, nên đây là cụm danh từ.',
        },
        {
          kind: 'mcq',
          id: 'nv-p1-7',
          prompt: 'Trong thơ lục bát, tiếng thứ 6 của dòng lục thường bắt vần với tiếng thứ mấy của dòng bát?',
          options: ['Tiếng thứ 2.', 'Tiếng thứ 4.', 'Tiếng thứ 6.', 'Tiếng thứ 8.'],
          answerIndex: 2,
          points: 0.75,
          explanation: 'Quy luật vần lục bát: tiếng 6 dòng lục vần với tiếng 6 dòng bát; tiếng 8 dòng bát vần với tiếng 6 dòng lục kế tiếp.',
        },
        {
          kind: 'mcq',
          id: 'nv-p1-8',
          prompt: 'Khi viết một đoạn văn (8–10 câu) nêu cảm xúc về bài thơ, quy định nào về hình thức là BẮT BUỘC?',
          options: [
            'Chia thành 3 đoạn nhỏ tách biệt.',
            'Viết thành một đoạn văn hoàn chỉnh, chỉ lùi đầu dòng một lần ở câu đầu và không xuống dòng giữa chừng.',
            'Chép lại toàn bộ bài thơ vào đoạn văn.',
            'Chỉ cần gạch đầu dòng các ý chính.',
          ],
          answerIndex: 1,
          points: 0.75,
          explanation: 'Đoạn văn yêu cầu trình bày liền mạch trong một đoạn duy nhất, đủ Mở đoạn – Thân đoạn – Kết đoạn.',
        },
        {
          kind: 'essay',
          id: 'nv-p1-e1',
          prompt:
            'Đọc câu ca dao sau:\n“Công cha như núi Thái Sơn\nNghĩa mẹ như nước trong nguồn chảy ra.”\nChỉ ra biện pháp tu từ được sử dụng và nêu tác dụng của biện pháp tu từ đó.',
          points: 4,
          hint: 'Biện pháp so sánh (công cha như núi Thái Sơn; nghĩa mẹ như nước trong nguồn). Tác dụng nghệ thuật + nhấn mạnh công ơn vĩ đại, bất tận của cha mẹ.',
          sampleAnswer:
            '- Biện pháp tu từ: [[So sánh]] ([[công cha]] như [[núi Thái Sơn]]; [[nghĩa mẹ]] như [[nước trong nguồn chảy ra]]).\n- Tác dụng:\n  + Nghệ thuật: giúp câu ca dao [[giàu hình ảnh, gợi cảm, dễ đi vào lòng người]].\n  + Nội dung: nhấn mạnh [[công lao to lớn, vững chãi]] của cha và [[tình yêu thương dạt dào, bất tận]] của mẹ; nhắc nhở con cháu phải luôn [[kính trọng, hiếu thảo và biết ơn]] cha mẹ.',
          rubric: [
            { label: 'Gọi đúng tên biện pháp tu từ: So sánh', weight: 1, keywords: ['so sanh'] },
            { label: 'Chỉ ra đúng 2 vế so sánh (núi Thái Sơn & nước trong nguồn)', weight: 1, keywords: ['nui thai son', 'nuoc trong nguon'] },
            { label: 'Nêu tác dụng nghệ thuật (gợi hình, gợi cảm, sinh động)', weight: 0.75, keywords: ['goi hinh|goi cam|sinh dong'] },
            { label: 'Nêu tác dụng nội dung (công ơn to lớn/bất tận của cha mẹ & đạo hiếu)', weight: 1.25, keywords: ['cong lao|cong on|to lon|vung chai|bat tan', 'hieu thao|biet on|kinh trong'] },
          ],
        },
      ],
    },
  ],
  examBlueprint: {
    mcqCount: 0,
    mcqPoints: 0,
    essaySlotPoints: [1, 1, 1, 1, 2, 4],
    essaySlotTags: ['doc-hieu-1', 'doc-hieu-2', 'doc-hieu-3', 'doc-hieu-4', 'viet-doan', 'viet-bai'],
    durationMinutes: 90,
    titlePrefix: 'Đề luyện tập ngẫu nhiên Ngữ văn 6',
  },
  questionPool: {
    mcqs: [],
    essays: [
      {
        kind: 'essay',
        id: 'nv-qe-dh1-1',
        tag: 'doc-hieu-1',
        passage: {
          title: 'Trích “Việt Nam quê hương ta” (Nguyễn Đình Thi)',
          content:
            'Việt Nam đất nước ta ơi\nMênh mông biển lúa đâu trời đẹp hơn\nCánh cò bay lả rập rờn\nMây mờ che đỉnh Trường Sơn sớm chiều.',
        },
        prompt:
          'Câu 1 (Đọc hiểu): Xác định thể thơ của đoạn thơ trên, nêu dấu hiệu nhận biết và chỉ ra hai từ láy có trong đoạn thơ.',
        points: 1,
        hint: 'Đếm số tiếng từng dòng (6 – 8 – 6 – 8); tìm hai từ láy gợi không gian rộng lớn và dáng bay của cánh cò.',
        sampleAnswer:
          '- Thể thơ: [[Thơ lục bát]].\n- Dấu hiệu nhận biết: Gồm các cặp câu [[6 tiếng (lục)]] và [[8 tiếng (bát)]] luân phiên; tiếng thứ 6 câu lục gieo vần với tiếng thứ 6 câu bát (ơi – trời, hơn – rờn), tiếng thứ 8 câu bát vần với tiếng thứ 6 câu lục tiếp theo (hơn – rờn – Sơn).\n- Hai từ láy trong đoạn thơ: [[“mênh mông”]] và [[“rập rờn”]].',
        rubric: [
          { label: 'Xác định đúng thể thơ lục bát và dấu hiệu (6–8 tiếng, gieo vần)', weight: 0.6, keywords: ['luc bat', '6|8|van'] },
          { label: 'Tìm đúng từ láy: mênh mông, rập rờn', weight: 0.4, keywords: ['menh mong', 'rap ron'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-qe-dh1-2',
        tag: 'doc-hieu-1',
        passage: {
          title: 'Trích “Bài học đường đời đầu tiên” (Tô Hoài)',
          content:
            'Thỉnh thoảng, muốn thử sự lợi hại của những chiếc vuốt, tôi co cẳng lên, đạp phanh phách vào các ngọn cỏ. Những ngọn cỏ gãy rạp, y như có nhát dao vừa lia qua. Đôi cánh tôi, trước kia ngắn hủn hoẳn, bây giờ thành cái áo dài kín xuống tận chấm đuôi.',
        },
        prompt:
          'Câu 1 (Đọc hiểu): Xác định ngôi kể của đoạn truyện trên (nêu dấu hiệu nhận biết) và tìm ít nhất hai từ láy xuất hiện trong đoạn trích.',
        points: 1,
        hint: 'Chú ý đại từ xưng hô của người kể chuyện (“tôi”) và các từ láy âm/vần như thỉnh thoảng, phanh phách, hủn hoẳn.',
        sampleAnswer:
          '- Ngôi kể: [[Ngôi thứ nhất]] (người kể chuyện xưng [[“tôi”]], trực tiếp kể lại hành động và ngoại hình của mình).\n- Các từ láy trong đoạn trích: [[“thỉnh thoảng”]], [[“phanh phách”]], [[“hủn hoẳn”]] (nêu đúng ít nhất 2 từ).',
        rubric: [
          { label: 'Xác định đúng ngôi kể thứ nhất (xưng “tôi”)', weight: 0.6, keywords: ['ngoi thu nhat|thu nhat', 'toi'] },
          { label: 'Tìm đúng ít nhất 2 từ láy (thỉnh thoảng, phanh phách, hủn hoẳn)', weight: 0.4, keywords: ['thinh thoang|phanh phach|hun hoan'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-qe-dh1-3',
        tag: 'doc-hieu-1',
        passage: {
          title: 'Trích “À ơi tay mẹ” (Bình Nguyên)',
          content:
            'Bàn tay mẹ chắn mưa sa\nBàn tay mẹ chặn bão qua mùa màng\nVẫn bàn tay mẹ dịu dàng\nÀ ơi này cái trăng vàng ngủ ngon.',
        },
        prompt:
          'Câu 1 (Đọc hiểu): Xác định thể thơ của đoạn thơ trên, chỉ ra cách gieo vần và tìm một từ láy có trong đoạn thơ.',
        points: 1,
        hint: 'Đoạn thơ theo cặp 6–8 tiếng; chú ý tiếng 6 và 8 ở mỗi cặp câu (sa – qua, màng – dàng – vàng) và từ láy “dịu dàng”.',
        sampleAnswer:
          '- Thể thơ: [[Thơ lục bát]] (cặp câu 6 tiếng và 8 tiếng xen kẽ).\n- Cách gieo vần: Tiếng thứ 6 câu lục vần với tiếng thứ 6 câu bát ([[sa – qua]], [[dàng – vàng]]); tiếng thứ 8 câu bát vần với tiếng thứ 6 câu lục tiếp theo ([[màng – dàng]]).\n- Từ láy: [[“dịu dàng”]].',
        rubric: [
          { label: 'Xác định đúng thể thơ lục bát', weight: 0.4, keywords: ['luc bat'] },
          { label: 'Chỉ đúng cách gieo vần (sa – qua, màng – dàng – vàng)', weight: 0.3, keywords: ['sa|qua|mang|dang|vang|van'] },
          { label: 'Tìm đúng từ láy: dịu dàng', weight: 0.3, keywords: ['diu dang'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-qe-dh2-1',
        tag: 'doc-hieu-2',
        passage: {
          title: 'Trích “Quê hương” (Đỗ Trung Quân)',
          content:
            'Quê hương là chùm khế ngọt\nCho con trèo hái mỗi ngày\nQuê hương là đường đi học\nCon về rợp bướm vàng bay.',
        },
        prompt:
          'Câu 2 (Đọc hiểu): Tìm cụm danh từ trong câu thơ “Quê hương là chùm khế ngọt”, chỉ ra danh từ trung tâm và nêu tác dụng của việc sử dụng cụm danh từ đó.',
        points: 1,
        hint: 'Cụm danh từ là “chùm khế ngọt”, danh từ trung tâm là “chùm khế” (hoặc “khế”), bổ sung đặc điểm “ngọt” giúp hình ảnh thêm cụ thể, thân thương.',
        sampleAnswer:
          '- Cụm danh từ: [[“chùm khế ngọt”]].\n- Danh từ trung tâm: [[“chùm khế”]] (hoặc [[“khế”]]).\n- Tác dụng: Giúp [[mở rộng thành phần vị ngữ]], làm cho hình ảnh quê hương trở nên [[cụ thể, gần gũi, giàu hương vị tuổi thơ]] và gợi cảm xúc thân thương.',
        rubric: [
          { label: 'Tìm đúng cụm danh từ “chùm khế ngọt”', weight: 0.4, keywords: ['chum khe ngot'] },
          { label: 'Xác định đúng danh từ trung tâm “chùm khế” / “khế”', weight: 0.3, keywords: ['chum khe|khe'] },
          { label: 'Nêu tác dụng mở rộng câu, gợi hình ảnh cụ thể, gần gũi', weight: 0.3, keywords: ['cu the|sinh dong|mo rong|gan gui|hinh anh'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-qe-dh2-2',
        tag: 'doc-hieu-2',
        passage: {
          title: 'Ngữ liệu Thực hành Tiếng Việt',
          content: 'Bờ tre xanh mướt khẽ đung đưa trong làn gió sớm mát rượi.',
        },
        prompt:
          'Câu 2 (Đọc hiểu): Tìm một cụm động từ và một cụm tính từ trong câu văn trên, đồng thời chỉ ra từ trung tâm của mỗi cụm từ.',
        points: 1,
        hint: 'Động từ chính là “đung đưa”; các tính từ chính là “xanh” (xanh mướt) hoặc “mát” (mát rượi).',
        sampleAnswer:
          '- Cụm động từ: [[“khẽ đung đưa trong làn gió sớm mát rượi”]] (hoặc “khẽ đung đưa”) → Động từ trung tâm: [[“đung đưa”]].\n- Cụm tính từ: [[“xanh mướt”]] (hoặc [[“mát rượi”]]) → Tính từ trung tâm: [[“xanh”]] (hoặc [[“mát”]]).',
        rubric: [
          { label: 'Tìm đúng cụm động từ và động từ trung tâm “đung đưa”', weight: 0.5, keywords: ['dung dua', 'khe dung dua|trong lan gio'] },
          { label: 'Tìm đúng cụm tính từ (“xanh mướt” hoặc “mát rượi”) và từ trung tâm', weight: 0.5, keywords: ['xanh muot|mat ruoi'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-qe-dh2-3',
        tag: 'doc-hieu-2',
        passage: {
          title: 'Ngữ liệu phân biệt từ đồng âm và từ đa nghĩa',
          content:
            '(1) Mùa thu, lúa ngoài đồng đã chín vàng.\n(2) Em năm nay học lớp 6, còn em trai em mới chín tuổi.\n(3) Quả chín trên cành tỏa hương thơm ngọt.\n(4) Anh ấy suy nghĩ rất chín chắn trước khi quyết định.',
        },
        prompt:
          'Câu 2 (Đọc hiểu): Xác định từ “chín” ở cặp câu nào là từ đồng âm và ở cặp câu nào là từ đa nghĩa? Giải thích ngắn gọn vì sao.',
        points: 1,
        hint: 'Từ đồng âm có nghĩa khác hẳn nhau (lúa chín vs số 9); từ đa nghĩa có nghĩa chuyển liên hệ với nghĩa gốc (quả chín → suy nghĩ chín chắn).',
        sampleAnswer:
          '- [[Từ đồng âm]]: cặp câu [[(1) và (2)]] (hoặc (2) và (3)) vì “chín” ở (1) chỉ trạng thái lúa đến độ thu hoạch, còn “chín” ở (2) chỉ [[số lượng 9]] — hai nghĩa hoàn toàn không liên quan nhau.\n- [[Từ đa nghĩa]]: cặp câu [[(3) và (4)]] (hoặc (1) và (4)) vì “chín” ở (3) là nghĩa gốc (đã đến độ đầy đủ, phát triển trọn vẹn), còn “chín” ở (4) là nghĩa chuyển (suy nghĩ [[kỹ lưỡng, thấu đáo]]), có mối liên hệ về nghĩa.',
        rubric: [
          { label: 'Chỉ đúng từ đồng âm (cặp có câu 2 – số 9) và giải thích nghĩa khác hẳn nhau', weight: 0.5, keywords: ['dong am', 'so 9|so luong|khac han|khong lien quan'] },
          { label: 'Chỉ đúng từ đa nghĩa (cặp 3–4 hoặc 1–4) và giải thích có mối liên hệ nghĩa gốc – nghĩa chuyển', weight: 0.5, keywords: ['da nghia', 'nghia goc|nghia chuyen|lien he|ky luong|thau dao'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-qe-dh3-1',
        tag: 'doc-hieu-3',
        passage: {
          title: 'Ca dao về công ơn cha mẹ',
          content:
            'Công cha như núi Thái Sơn\nNghĩa mẹ như nước trong nguồn chảy ra\nMột lòng thờ mẹ kính cha\nCho tròn chữ hiếu mới là đạo con.',
        },
        prompt:
          'Câu 3 (Đọc hiểu): Chỉ ra và nêu tác dụng của biện pháp tu từ so sánh trong hai câu ca dao đầu.',
        points: 1,
        hint: 'Chỉ ra 2 vế so sánh (công cha – núi Thái Sơn; nghĩa mẹ – nước trong nguồn) rồi nêu tác dụng nghệ thuật và tác dụng nội dung.',
        sampleAnswer:
          '- Biện pháp tu từ [[so sánh]]: so sánh [[“công cha”]] với [[“núi Thái Sơn”]] và [[“nghĩa mẹ”]] với [[“nước trong nguồn chảy ra”]] (từ so sánh “như”).\n- Tác dụng:\n  + Nghệ thuật: Làm cho câu ca dao [[sinh động, giàu hình ảnh, giàu sức gợi cảm]], dễ ghi nhớ.\n  + Nội dung: Nhấn mạnh [[công lao to lớn, vững chãi]] của cha và [[tình yêu thương dạt dào, bất tận]] của mẹ; nhắc nhở con cháu lòng [[hiếu thảo và biết ơn]].',
        rubric: [
          { label: 'Gọi tên và chỉ ra đúng 2 hình ảnh so sánh (núi Thái Sơn, nước trong nguồn)', weight: 0.4, keywords: ['so sanh', 'nui thai son', 'nuoc trong nguon'] },
          { label: 'Nêu tác dụng nghệ thuật (sinh động, gợi hình, gợi cảm)', weight: 0.25, keywords: ['sinh dong|goi hinh|goi cam'] },
          { label: 'Nêu tác dụng nội dung (công lao to lớn/bất tận của cha mẹ & đạo hiếu)', weight: 0.35, keywords: ['cong lao|cong on|to lon|bat tan', 'hieu thao|biet on'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-qe-dh3-2',
        tag: 'doc-hieu-3',
        passage: {
          title: 'Trích “Cây dừa” (Trần Đăng Khoa)',
          content:
            'Cây dừa xanh tỏa nhiều tàu\nDang tay đón gió, gật đầu gọi trăng\nThân dừa bạc phếch tháng năm\nQuả dừa – đàn lợn con nằm trên cao.',
        },
        prompt:
          'Câu 3 (Đọc hiểu): Chỉ ra và phân tích tác dụng của biện pháp tu từ nhân hóa trong câu thơ “Dang tay đón gió, gật đầu gọi trăng”.',
        points: 1,
        hint: 'Chỉ ra các từ chỉ hoạt động của con người gán cho cây dừa (dang tay, đón, gật đầu, gọi) → tác dụng nghệ thuật & nội dung.',
        sampleAnswer:
          '- Biện pháp tu từ [[nhân hóa]]: dùng những hành động của con người ([[“dang tay”]], [[“đón”]], [[“gật đầu”]], [[“gọi”]]) để miêu tả cây dừa.\n- Tác dụng:\n  + Nghệ thuật: Giúp câu thơ [[sinh động, gợi hình, gợi cảm]], khiến hình ảnh cây dừa trở nên [[gần gũi, có hồn]] như con người.\n  + Nội dung: Làm nổi bật vẻ đẹp [[hiếu khách, đầy sức sống, gắn bó với thiên nhiên]] của cây dừa và thể hiện [[tình yêu thiên nhiên, quê hương]] tha thiết của tác giả.',
        rubric: [
          { label: 'Gọi đúng tên nhân hóa và chỉ ra từ ngữ (dang tay, đón gió, gật đầu, gọi trăng)', weight: 0.4, keywords: ['nhan hoa', 'dang tay|gat dau|don gio|goi trang'] },
          { label: 'Tác dụng nghệ thuật: sinh động, gợi hình, gần gũi, có hồn', weight: 0.25, keywords: ['sinh dong|goi hinh|gan gui|co hon'] },
          { label: 'Tác dụng nội dung: vẻ đẹp sống động của cây dừa & tình yêu quê hương/thiên nhiên', weight: 0.35, keywords: ['suc song|thien nhien|que huong|yeu'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-qe-dh3-3',
        tag: 'doc-hieu-3',
        passage: {
          title: 'Trích “Mẹ” (Đỗ Trung Lai)',
          content:
            'Lưng mẹ còng rồi\nCau thì vẫn thẳng\nCau – ngọn xanh rờn\nMẹ – đầu bạc trắng\nMột miếng cau khô\nKhô gầy như mẹ\nCon nâng trên tay\nKhông cầm được lệ.',
        },
        prompt:
          'Câu 3 (Đọc hiểu): Chỉ ra và nêu tác dụng của biện pháp tu từ so sánh trong hai câu thơ “Một miếng cau khô / Khô gầy như mẹ”.',
        points: 1,
        hint: 'So sánh “miếng cau khô” với “mẹ” (từ “như”, nét tương đồng “khô gầy”) → gợi sự già yếu, vất vả của mẹ và nỗi xót xa của con.',
        sampleAnswer:
          '- Biện pháp tu từ [[so sánh]]: so sánh [[“miếng cau khô”]] với [[“mẹ”]] (phương diện so sánh “khô gầy”, từ so sánh “như”).\n- Tác dụng:\n  + Nghệ thuật: Tạo hình ảnh thơ [[chân thực, giàu sức gợi hình, gợi cảm]], gây xúc động mạnh.\n  + Nội dung: Khắc họa rõ nét sự [[già nua, gầy yếu, tảo tần]] của người mẹ theo năm tháng, qua đó thể hiện [[nỗi xót xa, tình yêu thương sâu sắc]] của người con dành cho mẹ.',
        rubric: [
          { label: 'Chỉ ra đúng biện pháp so sánh: miếng cau khô – khô gầy như mẹ', weight: 0.4, keywords: ['so sanh', 'mieng cau kho|cau kho', 'me'] },
          { label: 'Tác dụng nghệ thuật: giàu hình ảnh, gợi cảm, xúc động', weight: 0.25, keywords: ['goi hinh|goi cam|xuc dong|chan thuc'] },
          { label: 'Tác dụng nội dung: sự già yếu/tảo tần của mẹ & nỗi xót xa, thương yêu của con', weight: 0.35, keywords: ['gia|gay|tao tan|vat va', 'xot xa|yeu thuong|kinh yeu'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-qe-dh4-1',
        tag: 'doc-hieu-4',
        passage: {
          title: 'Trích “À ơi tay mẹ” (Bình Nguyên)',
          content:
            'Bàn tay mẹ chắn mưa sa\nBàn tay mẹ chặn bão qua mùa màng\nVẫn bàn tay mẹ dịu dàng\nÀ ơi này cái trăng vàng ngủ ngon.',
        },
        prompt:
          'Câu 4 (Đọc hiểu): Từ hình ảnh bàn tay mẹ trong đoạn thơ trên, em rút ra bài học gì về tình cảm và những việc làm cụ thể để thể hiện lòng biết ơn đối với mẹ?',
        points: 1,
        hint: 'Nêu nhận thức về sự hi sinh của mẹ + 3 việc làm cụ thể (ngoan ngoãn học tập, chia sẻ việc nhà, quan tâm sức khỏe của mẹ...).',
        sampleAnswer:
          '- Bài học nhận thức: Hiểu và trân trọng [[sự hi sinh thầm lặng, tình yêu thương bao la]] mà mẹ luôn dành để che chở cho con.\n- Việc làm cụ thể:\n  + [[Chăm ngoan, lễ phép, cố gắng học tập]] tốt để mẹ yên lòng.\n  + [[Phụ giúp mẹ việc nhà]] vừa sức để đôi tay mẹ đỡ vất vả.\n  + Thường xuyên [[quan tâm, hỏi thăm]], nói lời yêu thương và biết ơn mẹ mỗi ngày.',
        rubric: [
          { label: 'Nhận thức được sự hi sinh, tình yêu thương của mẹ', weight: 0.35, keywords: ['hi sinh|yeu thuong|che cho|tran trong'] },
          { label: 'Nêu việc làm cụ thể: chăm ngoan, học giỏi, lễ phép', weight: 0.35, keywords: ['cham ngoan|hoc tap|le phep|hieu thao'] },
          { label: 'Biết phụ giúp việc nhà, quan tâm chia sẻ với mẹ', weight: 0.3, keywords: ['phu giup|viec nha|quan tam|chia se'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-qe-dh4-2',
        tag: 'doc-hieu-4',
        passage: {
          title: 'Trích “Bức tranh của em gái tôi” (Tạ Duy Anh)',
          content:
            'Tôi giật sững người. Chẳng hiểu sao tôi phải bám chặt lấy tay mẹ. Thoạt tiên là sự ngỡ ngàng, rồi đến hãnh diện, sau đó là xấu hổ. Dưới mắt em tôi, tôi hoàn hảo đến thế kia ư? Tôi nhìn như thôi miên vào dòng chữ đề trên bức tranh: “Anh trai tôi”.',
        },
        prompt:
          'Câu 4 (Đọc hiểu): Qua sự thay đổi tâm trạng của nhân vật người anh khi đứng trước bức tranh em gái vẽ mình, em rút ra bài học ứng xử nào cho bản thân?',
        points: 1,
        hint: 'Nêu bài học về vượt qua lòng đố kị, biết vui mừng trước thành công của người khác, biết nhận lỗi và yêu thương, trân trọng người thân.',
        sampleAnswer:
          'Qua đoạn trích, em rút ra những bài học ứng xử quý giá:\n- Không nên [[ghen tị, đố kị]] hay ích kỉ trước tài năng, thành công của anh chị em và bạn bè.\n- Phải biết [[nhìn nhận lại bản thân, dũng cảm nhận lỗi]] và sửa chữa khi mình sai.\n- Sống [[nhân hậu, vị tha, yêu thương và trân trọng]] tình cảm chân thành của những người thân trong gia đình.',
        rubric: [
          { label: 'Không ghen tị, đố kị với người khác', weight: 0.35, keywords: ['ghen ti|do ki|ich ki'] },
          { label: 'Biết tự nhận lỗi, hoàn thiện bản thân', weight: 0.35, keywords: ['nhan loi|sua sai|nhin nhan|xau ho'] },
          { label: 'Sống nhân hậu, vị tha, yêu thương gia đình/bạn bè', weight: 0.3, keywords: ['vi tha|nhan hau|yeu thuong|tran trong'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-qe-dh4-3',
        tag: 'doc-hieu-4',
        passage: {
          title: 'Trích “Quê hương” (Đỗ Trung Quân)',
          content:
            'Quê hương mỗi người chỉ một\nNhư là chỉ một mẹ thôi\nQuê hương nếu ai không nhớ\nSẽ không lớn nổi thành người.',
        },
        prompt:
          'Câu 4 (Đọc hiểu): Em hiểu thông điệp của hai câu thơ cuối như thế nào? Là học sinh lớp 6, em cần làm gì để thể hiện tình yêu quê hương, đất nước?',
        points: 1,
        hint: 'Giải thích ý nghĩa gắn bó với cội nguồn để trưởng thành + nêu 2–3 việc làm thiết thực của học sinh (học tốt, giữ vệ sinh môi trường, trân trọng truyền thống...).',
        sampleAnswer:
          '- Thông điệp hai câu thơ cuối: [[Quê hương là cội nguồn]] nuôi dưỡng tâm hồn mỗi con người; ai quên quê hương, quên cội nguồn sẽ không thể [[trưởng thành trọn vẹn về nhân cách]].\n- Việc làm của học sinh lớp 6:\n  + [[Chăm chỉ học tập, rèn luyện đạo đức]] để sau này góp phần xây dựng quê hương.\n  + [[Giữ gìn vệ sinh môi trường]], bảo vệ cảnh quan xanh – sạch – đẹp nơi mình sống.\n  + [[Tự hào, giữ gìn bản sắc văn hóa]], truyền thống tốt đẹp của quê hương, đất nước.',
        rubric: [
          { label: 'Hiểu thông điệp: quê hương là cội nguồn giúp con người trưởng thành', weight: 0.4, keywords: ['coi nguon|truong thanh|nhan cach|nho ve'] },
          { label: 'Việc làm cụ thể: học tập rèn luyện tốt', weight: 0.3, keywords: ['hoc tap|ren luyen|xay dung'] },
          { label: 'Việc làm cụ thể: bảo vệ môi trường, giữ gìn truyền thống quê hương', weight: 0.3, keywords: ['moi truong|truyen thong|van hoa|bao ve'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-qe-vd-1',
        tag: 'viet-doan',
        passage: {
          title: 'Trích “Việt Nam quê hương ta” (Nguyễn Đình Thi)',
          content:
            'Việt Nam đất nước ta ơi\nMênh mông biển lúa đâu trời đẹp hơn\nCánh cò bay lả rập rờn\nMây mờ che đỉnh Trường Sơn sớm chiều.',
        },
        prompt:
          'Câu 1 (Viết – 2,0 điểm): Viết một đoạn văn ngắn (8–10 câu) ghi lại cảm xúc của em về đoạn thơ trích trong bài “Việt Nam quê hương ta” của tác giả Nguyễn Đình Thi.',
        points: 2,
        hint: 'Viết 1 đoạn văn liền mạch (không xuống dòng): Giới thiệu tác giả, tác phẩm, cảm xúc tự hào → Phân tích vẻ đẹp thiên nhiên bình dị (biển lúa mênh mông, cánh cò rập rờn, đỉnh Trường Sơn) & thể thơ lục bát → Khẳng định tình yêu quê hương của em.',
        sampleAnswer:
          'Đoạn thơ mở đầu bài [[“Việt Nam quê hương ta”]] của nhà thơ [[Nguyễn Đình Thi]] đã khơi dậy trong em niềm [[tự hào và tình yêu tha thiết]] dành cho đất nước mình. Bằng [[thể thơ lục bát]] mềm mại, ngọt ngào cùng lời gọi thân thương “Việt Nam đất nước ta ơi”, tác giả đã mở ra một bức tranh thiên nhiên vừa [[trù phú, rộng lớn]] vừa [[bình dị, nên thơ]]. Hình ảnh [[“mênh mông biển lúa”]] kết hợp với [[từ láy]] “mênh mông”, “rập rờn” gợi lên cánh đồng lúa bao la và dáng bay thanh bình của những [[cánh cò]] trắng muốt. Không chỉ dịu dàng ở đồng bằng, đất nước ta còn hiện lên [[hùng vĩ, kì vĩ]] qua hình ảnh “Mây mờ che đỉnh Trường Sơn sớm chiều”. Âm điệu êm ái và những hình ảnh gần gũi ấy khiến em cảm nhận sâu sắc vẻ đẹp tuyệt vời của non sông Việt Nam. Đọc đoạn thơ, em càng thêm [[yêu quý, tự hào]] về quê hương và tự nhủ sẽ cố gắng học tập thật tốt để góp phần xây dựng đất nước ngày càng giàu đẹp.',
        rubric: [
          { label: 'Giới thiệu tên bài thơ, tác giả Nguyễn Đình Thi và cảm xúc chung (tự hào, yêu mến)', weight: 0.5, keywords: ['viet nam que huong ta', 'nguyen dinh thi', 'tu hao|yeu|cam xuc'] },
          { label: 'Nhận xét thể thơ lục bát và hình ảnh đồng lúa mênh mông, cánh cò rập rờn', weight: 0.5, keywords: ['luc bat', 'bien lua|canh co|menh mong|rap ron'] },
          { label: 'Phân tích vẻ đẹp hùng vĩ của đỉnh Trường Sơn và nghệ thuật ngôn từ', weight: 0.5, keywords: ['truong son', 'hung vi|binh di|tu lay|hinh anh'] },
          { label: 'Khẳng định tình cảm, trách nhiệm của bản thân và đảm bảo hình thức 1 đoạn văn', weight: 0.5, keywords: ['yeu que huong|dat nuoc|hoc tap|xay dung'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-qe-vd-2',
        tag: 'viet-doan',
        passage: {
          title: 'Trích “À ơi tay mẹ” (Bình Nguyên)',
          content:
            'Bàn tay mẹ chắn mưa sa\nBàn tay mẹ chặn bão qua mùa màng\nVẫn bàn tay mẹ dịu dàng\nÀ ơi này cái trăng vàng ngủ ngon.',
        },
        prompt:
          'Câu 1 (Viết – 2,0 điểm): Viết một đoạn văn ngắn (8–10 câu) thể hiện cảm xúc của em về đoạn thơ trích trong bài “À ơi tay mẹ” của tác giả Bình Nguyên.',
        points: 2,
        hint: 'Viết 1 đoạn văn liền mạch: Giới thiệu bài thơ, tác giả → Phân tích điệp ngữ “bàn tay mẹ”, sự đối lập giữa mạnh mẽ (chắn mưa sa, chặn bão qua) và dịu dàng (ru con ngủ) → Hình ảnh ẩn dụ “cái trăng vàng” → Tình cảm biết ơn mẹ.',
        sampleAnswer:
          'Đoạn thơ trích trong bài [[“À ơi tay mẹ”]] của tác giả [[Bình Nguyên]] đã để lại trong em nhiều [[cảm xúc xúc động và biết ơn]] sâu sắc về tình mẫu tử thiêng liêng. Sử dụng [[thể thơ lục bát]] mang âm hưởng lời ru ngọt ngào cùng [[điệp ngữ]] “Bàn tay mẹ”, nhà thơ đã khắc họa hình ảnh đôi bàn tay vừa [[kiên cường]] vừa [[ấm áp]]. Trước những khó khăn, thử thách của cuộc đời như “mưa sa”, “bão qua mùa màng”, bàn tay mẹ luôn bền bỉ [[che chở, bảo vệ]] cho con được bình yên. Thế nhưng khi trở về bên con, chính đôi bàn tay chai sần ấy lại vô cùng [[dịu dàng]], nâng niu giấc ngủ tuổi thơ qua tiếng hát “À ơi”. Hình ảnh [[ẩn dụ]] “cái trăng vàng” thật đẹp và trìu mến, cho thấy trong lòng mẹ, con chính là báu vật sáng trong và quý giá nhất. Đọc xong đoạn thơ, em càng thấm thía [[công ơn sinh thành, dưỡng dục]] của mẹ và tự hứa sẽ luôn chăm ngoan, hiếu thảo, phụ giúp mẹ mỗi ngày.',
        rubric: [
          { label: 'Giới thiệu bài thơ “À ơi tay mẹ”, tác giả Bình Nguyên và cảm xúc xúc động', weight: 0.5, keywords: ['a oi tay me', 'binh nguyen', 'xuc dong|biet on|tinh mau tu'] },
          { label: 'Phân tích điệp ngữ “bàn tay mẹ”, sự che chở trước mưa bão và nét dịu dàng', weight: 0.5, keywords: ['ban tay me', 'che cho|mua|bao|diu dang'] },
          { label: 'Nhận xét thể thơ lục bát/lời ru và hình ảnh ẩn dụ “cái trăng vàng”', weight: 0.5, keywords: ['luc bat|loi ru', 'trang vang|an du'] },
          { label: 'Liên hệ tình cảm biết ơn, hiếu thảo với mẹ', weight: 0.5, keywords: ['biet on|hieu thao|cham ngoan|yeu thuong'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-qe-vd-3',
        tag: 'viet-doan',
        passage: {
          title: 'Ca dao Việt Nam',
          content:
            'Công cha như núi Thái Sơn\nNghĩa mẹ như nước trong nguồn chảy ra\nMột lòng thờ mẹ kính cha\nCho tròn chữ hiếu mới là đạo con.',
        },
        prompt:
          'Câu 1 (Viết – 2,0 điểm): Viết một đoạn văn ngắn (8–10 câu) ghi lại cảm xúc của em về bài ca dao lục bát trên.',
        points: 2,
        hint: 'Viết 1 đoạn văn liền mạch: Giới thiệu bài ca dao quen thuộc → Phân tích biện pháp so sánh (núi Thái Sơn, nước trong nguồn) → Phân tích lời răn dạy ở hai câu cuối (“chữ hiếu”, “đạo con”) → Cảm xúc và lời hứa của bản thân.',
        sampleAnswer:
          'Bài [[ca dao]] “Công cha như núi Thái Sơn...” là một trong những lời hát dân gian quen thuộc đã gieo vào lòng em nhiều [[cảm xúc sâu lắng và biết ơn]] về tình cảm gia đình. Bằng [[thể thơ lục bát]] giản dị, dễ thuộc cùng [[biện pháp tu từ so sánh]] giàu sức gợi, tác giả dân gian đã ví [[công cha]] vững chãi, lớn lao như [[núi Thái Sơn]] và [[nghĩa mẹ]] dịu dàng, bất tận như dòng [[nước trong nguồn chảy ra]]. Những hình ảnh thiên nhiên vĩ đại ấy giúp em cảm nhận rõ hơn sự [[hi sinh thầm lặng]] suốt đời của cha mẹ dành cho con cái. Hai câu thơ cuối vang lên như một lời nhắc nhở ân cần về [[chữ hiếu]] và [[đạo làm con]]: phải luôn một lòng thờ kính, yêu thương và chăm sóc đấng sinh thành. Mỗi lần nhẩm đọc lại bài ca dao, em lại thấy ấm áp và tự nhắc nhở mình phải sống [[hiếu thảo, lễ phép]], chăm chỉ học tập để không phụ lòng mong mỏi của cha mẹ.',
        rubric: [
          { label: 'Giới thiệu bài ca dao và cảm xúc chung (biết ơn, sâu lắng)', weight: 0.5, keywords: ['ca dao', 'biet on|cam xuc|xuc dong'] },
          { label: 'Phân tích biện pháp so sánh “núi Thái Sơn” & “nước trong nguồn”', weight: 0.5, keywords: ['so sanh', 'nui thai son', 'nuoc trong nguon'] },
          { label: 'Phân tích ý nghĩa hai câu cuối: chữ hiếu, đạo làm con', weight: 0.5, keywords: ['chu hieu|dao con|tho me kinh cha'] },
          { label: 'Nêu liên hệ, bài học bản thân (hiếu thảo, lễ phép, học tốt)', weight: 0.5, keywords: ['hieu thao|le phep|hoc tap|cham ngoan'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-qe-vb-1',
        tag: 'viet-bai',
        prompt:
          'Câu 2 (Viết – 4,0 điểm): Hãy viết bài văn (hoặc lập dàn ý chi tiết) tả lại cảnh một bữa cơm sum họp ấm cúng của gia đình em vào dịp cuối tuần.',
        points: 4,
        hint: 'Đủ 3 phần Mở – Thân – Kết: giới thiệu hoàn cảnh bữa cơm → tả khung cảnh chuẩn bị (bếp, mùi thức ăn, mọi người phụ giúp) → tả chi tiết lúc dùng bữa (mâm cơm, tiếng cười nói, cử chỉ quan tâm gắp thức ăn cho nhau) → cảm xúc gắn bó với gia đình.',
        sampleAnswer:
          '- [[Mở bài]]: Giới thiệu [[bữa cơm sum họp]] cuối tuần của gia đình em (thời gian, không gian phòng bếp ấm áp, cảm xúc háo hức mong chờ).\n- [[Thân bài]]:\n  + [[Tả bao quát – khâu chuẩn bị]]: Căn bếp rộn ràng tiếng xèo xèo trên chảo, mùi thơm ngào ngạt của canh chua, thịt kho, rau xào; bố mẹ tất bật nấu nướng, em giúp [[dọn bát đũa, bày mâm cơm]].\n  + [[Tả chi tiết diễn biến bữa cơm]]: Cả nhà quây quần bên mâm cơm đầy đặn, nóng hổi; ông bà/bố mẹ kể chuyện công việc, em khoe chuyện học tập ở lớp; những [[cử chỉ yêu thương]] như mẹ gắp thức ăn cho em, bố rót nước mời ông bà, [[tiếng cười nói rộn rã]].\n  + [[Tả không khí sau bữa cơm]]: Cả nhà cùng dọn dẹp, quây quần ăn hoa quả tráng miệng và trò chuyện vui vẻ.\n- [[Kết bài]]: Khẳng định [[ý nghĩa của bữa cơm gia đình]] — nơi gắn kết yêu thương, tiếp thêm năng lượng và niềm hạnh phúc cho em mỗi tuần.',
        rubric: [
          { label: 'Mở bài: giới thiệu hoàn cảnh, thời gian, không khí bữa cơm gia đình', weight: 0.75, keywords: ['bua com', 'gia dinh|cuoi tuan|am cung'] },
          { label: 'Thân bài: tả khung cảnh chuẩn bị, hương vị món ăn, sự phân công của các thành viên', weight: 1, keywords: ['bep|nau|mon an|bat dua|mui thom|chuan bi'] },
          { label: 'Thân bài: tả chi tiết cử chỉ quan tâm, tiếng cười nói khi quây quần bên mâm cơm', weight: 1.5, keywords: ['quay quan|gap thuc an|cuoi noi|tro chuyen|bo|me'] },
          { label: 'Kết bài: nêu cảm xúc yêu thương, trân trọng mái ấm gia đình', weight: 0.75, keywords: ['hanh phuc|yeu thuong|gan ket|mai am|tran trong'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-qe-vb-2',
        tag: 'viet-bai',
        prompt:
          'Câu 2 (Viết – 4,0 điểm): Hãy viết bài văn (hoặc lập dàn ý chi tiết) tả lại cảnh một buổi lễ chào cờ đầu tuần trang nghiêm tại sân trường em.',
        points: 4,
        hint: 'Đủ 3 phần Mở – Thân – Kết: không khí sáng thứ Hai → chuẩn bị xếp hàng ngay ngắn, đồng phục chỉnh tề → nghi lễ chào cờ (tiếng trống, Quốc ca, Đội ca, lá cờ đỏ sao vàng) → phần nhận xét thi đua và văn nghệ → cảm xúc tự hào, quyết tâm học tốt.',
        sampleAnswer:
          '- [[Mở bài]]: Giới thiệu [[buổi lễ chào cờ]] sáng thứ Hai đầu tuần ở sân trường (thời tiết sáng sớm trong lành, không khí trang trọng).\n- [[Thân bài]]:\n  + [[Trước giờ chào cờ]]: Học sinh các lớp trong bộ [[đồng phục trắng, khăn quàng đỏ]] xếp hàng ngay ngắn theo từng khối lớp dưới tán phượng xanh.\n  + [[Diễn biến nghi lễ chào cờ]]: Tiếng trống đội rộn vang, toàn trường đứng nghiêm hướng về [[lá cờ đỏ sao vàng]] tung bay trên bầu trời; bài hát [[Quốc ca]] và [[Đội ca]] vang lên hào hùng, trang nghiêm.\n  + [[Phần tổng kết và sinh hoạt]]: Thầy cô tổng phụ trách/Hiệu trưởng [[nhận xét thi đua]] tuần qua, trao cờ luân lưu cho lớp xuất sắc và phổ biến kế hoạch tuần mới; có thể xen kẽ tiết mục văn nghệ vui tươi.\n- [[Kết bài]]: Tiếng trống tan lễ vang lên, học sinh trở về lớp; nêu [[cảm xúc tự hào, yêu mái trường]] và quyết tâm phấn đấu học tập tốt trong tuần mới.',
        rubric: [
          { label: 'Mở bài: giới thiệu buổi lễ chào cờ đầu tuần và không gian sân trường', weight: 0.75, keywords: ['chao co', 'san truong|thu hai|dau tuan'] },
          { label: 'Thân bài: tả trang phục, hàng ngũ ngay ngắn trước khi bắt đầu lễ', weight: 1, keywords: ['dong phuc|khan quang do|xep hang|ngay ngan'] },
          { label: 'Thân bài: tả nghi lễ chào cờ trang nghiêm (cờ đỏ sao vàng, Quốc ca, trống đội) và phần nhận xét thi đua', weight: 1.5, keywords: ['quoc ca|la co|trang nghiem|trong', 'thi dua|hieu truong|nhan xet'] },
          { label: 'Kết bài: nêu cảm xúc tự hào, yêu trường lớp và quyết tâm học tập', weight: 0.75, keywords: ['tu hao|quyet tam|hoc tap|mai truong'] },
        ],
      },
      {
        kind: 'essay',
        id: 'nv-qe-vb-3',
        tag: 'viet-bai',
        prompt:
          'Câu 2 (Viết – 4,0 điểm): Hãy viết bài văn (hoặc lập dàn ý chi tiết) tả lại cảnh một phiên chợ quê buổi sáng (hoặc khu chợ gần nhà em) đông vui, nhộn nhịp.',
        points: 4,
        hint: 'Đủ 3 phần Mở – Thân – Kết: thời điểm đi chợ sáng cùng mẹ → tả bao quát không khí nhộn nhịp, màu sắc → tả chi tiết các gian hàng (rau củ, hoa quả, cá thịt, quà sáng) và cảnh mua bán, trò chuyện → cảm xúc yêu nét đẹp đời sống quê hương.',
        sampleAnswer:
          '- [[Mở bài]]: Giới thiệu dịp em theo mẹ đi [[phiên chợ sáng]] (thời gian sáng sớm, không khí mát mẻ, ấn tượng đầu tiên về sự nhộn nhịp).\n- [[Thân bài]]:\n  + [[Tả bao quát]]: Khi mặt trời vừa lên, khu chợ đã [[đông đúc, rộn rã]] tiếng xe cộ, tiếng chào mời, tiếng bước chân qua lại.\n  + [[Tả chi tiết các gian hàng]]: Hàng [[rau củ tươi xanh]] còn đọng sương sớm; hàng [[hoa quả]] rực rỡ sắc màu cam, đỏ, vàng; khu [[cá tôm]] tươi roi rói; góc [[quà sáng]] nghi ngút khói thơm mùi bún, xôi, bánh cuốn.\n  + [[Tả con người và hoạt động mua bán]]: Người bán [[niềm nở chào hàng]], người mua chọn lựa cẩn thận, hỏi giá và trò chuyện rôm rả, gần gũi.\n- [[Kết bài]]: Khi nắng lên cao, em theo mẹ ra về với làn đồ đầy ắp; nêu [[cảm xúc yêu mến]] vẻ đẹp bình dị, trù phú của cuộc sống quê hương.',
        rubric: [
          { label: 'Mở bài: giới thiệu phiên chợ sáng/khu chợ và dịp em quan sát', weight: 0.75, keywords: ['cho', 'buoi sang|sang som|phien cho'] },
          { label: 'Thân bài: tả không khí chung đông vui, âm thanh nhộn nhịp', weight: 1, keywords: ['nhon nhip|dong duc|tieng|chao moi|ron ra'] },
          { label: 'Thân bài: tả chi tiết các gian hàng (rau, quả, cá, quà sáng) và cảnh mua bán của con người', weight: 1.5, keywords: ['rau|hoa qua|ca|thit|gian hang', 'nguoi ban|nguoi mua|mua ban'] },
          { label: 'Kết bài: nêu cảm xúc yêu mến nét đẹp bình dị của quê hương', weight: 0.75, keywords: ['binh di|yeu men|que huong|gan bo|vui'] },
        ],
      },
    ],
  },
};
