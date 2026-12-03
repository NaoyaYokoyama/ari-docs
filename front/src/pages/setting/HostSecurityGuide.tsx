import { CircleAlert, CircleCheck, Info, ShieldQuestion } from "lucide-react";
import { type ReactNode, useState } from "react";

import Button from "@/components/common/Button";
import Dialog from "@/components/common/Dialog";

// この PC の公開（FN0005）のセキュリティの説明。専門の言葉を使わず、何が守られていて、何に気をつけるかを書く
type Section = { title: string; icon: ReactNode; items: { head: string; body: string }[] };

const SECTIONS: Section[] = [
  {
    title: "公開するとどうなるか",
    icon: <Info size={16} className="text-brand" />,
    items: [
      {
        head: "この PC が「みんなの置き場所」になります",
        body: "同じ社内のネットワークにいる PC の ari-works から、この PC のファイル・Wiki を使えるようになります。データはこの PC の中にだけあり、作成者やインターネット上のどこかに送られることはありません。",
      },
      {
        head: "使う人はログインが必要になります",
        body: "ユーザー ID とパスワードを知っている人だけが使えます。アカウントは管理者が「ユーザー管理」で作ります。この PC で使うときもログインします。",
      },
      {
        head: "見える範囲",
        body: "Folder のファイルと Wiki は、ログインした全員が見て、直して、消せます。Note とタスクは本人だけが見られます。人によって見せたくないファイルは置かないでください。",
      },
    ],
  },
  {
    title: "ari-works が守っていること",
    icon: <CircleCheck size={16} className="text-success" />,
    items: [
      {
        head: "パスワードを当てられにくくしています",
        body: "パスワードを続けて間違えると、しばらくログインできなくなります（既定では 5 回で 15 分）。パスワードは元に戻せない形で保存するので、この PC のデータを見られてもパスワードそのものはわかりません。",
      },
      {
        head: "管理の操作は決めた PC からだけです",
        body: "ユーザーの登録・サーバーの設定・バックアップの復元などは、登録した「管理者の PC」からしかできません。管理者のパスワードが漏れても、ほかの PC から管理の操作をされにくくしています。",
      },
      {
        head: "だれが何をしたかが残ります",
        body: "ファイルの削除・Wiki の変更・ログインの成功と失敗などを「変更の記録」に残します。困ったことが起きたとき、管理者があとから確かめられます。",
      },
      {
        head: "危ないファイルは直接開きません",
        body: "ほかの人が置いた .exe などの実行するファイルは、アプリから直接は開きません。消したファイルはゴミ箱に入るので、間違えて消されても戻せます。",
      },
    ],
  },
  {
    title: "あなたに気をつけてほしいこと",
    icon: <CircleAlert size={16} className="text-warning" />,
    items: [
      {
        head: "会社など、信頼できるネットワークだけで使う",
        body: "やり取りは暗号化していません。同じネットワークの中に悪意のある人がいると、のぞき見られるおそれがあります。カフェ・ホテル・駅などの公共の Wi-Fi につないでいるときは、公開をやめてください。",
      },
      {
        head: "ファイアウォールは「プライベート ネットワーク」だけを許可する",
        body: "公開したときに Windows の確認が出たら、「プライベート ネットワーク」だけにチェックを入れて許可します。「パブリック ネットワーク」は許可しないでください。",
      },
      {
        head: "インターネットには出さない",
        body: "ルーターの設定（ポートの開放・転送）で、外からこの PC につながるようにはしないでください。家や外から使いたいときは、会社の VPN を通してください。",
      },
      {
        head: "パスワードは人と使い回さない",
        body: "アカウントは 1 人に 1 つ作り、パスワードは人に教えないようにしてもらいます。辞めた人・使わなくなった人のアカウントは、管理者が消してください。",
      },
      {
        head: "この PC そのものを守る",
        body: "データは暗号化せずにこの PC に置きます。Windows にパスワードを付け、離れるときは画面をロックし、できれば BitLocker（ディスクの暗号化）を使ってください。",
      },
      {
        head: "バックアップを別の場所にも取る",
        body: "この PC が壊れると、みんなのデータが無くなります。設定の「バックアップ」で、保存先を別のディスクや NAS（ネットワークのディスク）にしてください。",
      },
    ],
  },
  {
    title: "こんなときは",
    icon: <ShieldQuestion size={16} className="text-muted-foreground" />,
    items: [
      {
        head: "知らない人がログインしようとしている気がする",
        body: "設定の「変更の記録」で、ログインの失敗が続いていないかを見ます。続いていれば、そのアカウントのパスワードを変え、ネットワークの担当の方に相談してください。",
      },
      {
        head: "PC を持ち出す・公共の場所につなぐ",
        body: "先にこの画面で「公開をやめる」を押してください。やめても、データとアカウントはそのまま残り、この PC の中からは使えます。",
      },
      {
        head: "もっと詳しく知りたい",
        body: "「導入と運用の手引き」の「セキュリティ」と「情報システムの担当の方へ」の章に、くわしく書いてあります。",
      },
    ],
  },
];

export default function HostSecurityGuide() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        <ShieldQuestion size={16} />
        セキュリティの説明
      </Button>
      <Dialog
        open={open}
        title="この PC の公開とセキュリティ"
        description="専門の知識が無くても大丈夫なように、守られていることと、気をつけることをまとめました"
        onClose={() => setOpen(false)}
        className="max-w-2xl"
        footer={<Button onClick={() => setOpen(false)}>閉じる</Button>}
      >
        <div className="max-h-[60vh] space-y-5 overflow-y-auto pr-1">
          {SECTIONS.map((section) => (
            <section key={section.title}>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                {section.icon}
                {section.title}
              </h3>
              <dl className="space-y-2 rounded-lg border border-border p-3">
                {section.items.map((item) => (
                  <div key={item.head}>
                    <dt className="text-sm font-medium">{item.head}</dt>
                    <dd className="mt-0.5 text-[0.8125rem] leading-relaxed text-muted-foreground">{item.body}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </Dialog>
    </>
  );
}
