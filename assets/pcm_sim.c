/* =====================================================================
 *  pcm_sim.c  —  PCM 脉冲编码调制与量化信噪比仿真（纯 C，无硬件）
 *
 *  信源编码主线：正弦信号抽样 -> 均匀量化 / A 律 13 折线压扩 -> 译码重建
 *               -> 统计量化信噪比 SQNR，比较编码位数与压扩方式的影响。
 *
 *  结果呈现：
 *    1) 控制台打印均匀量化 SQNR 对照表与字符条形图；
 *    2) 控制台打印满幅 A 律压扩与小信号对比；
 *    3) 同时把全部结果写入 pcm_results.csv，可用 Excel 绘制
 *       “位数—SQNR 曲线”和“均匀 vs 压扩”对比柱状图。
 *
 *  编译：gcc -O2 -Wall -o pcm_sim pcm_sim.c -lm
 *  运行：./pcm_sim（无参数）
 *  说明：所有信号参数集中在文件头宏定义区；量化噪声由量化模型直接计算，
 *        结果可复现。
 * ===================================================================== */
#define _USE_MATH_DEFINES
#include <stdio.h>
#include <math.h>
#include <errno.h>
#include <string.h>
#ifdef _MSC_VER
#include <direct.h>
#define PCM_GETCWD(buf, sz) _getcwd(buf, sz)
#else
#include <unistd.h>
#define PCM_GETCWD(buf, sz) getcwd(buf, sz)
#endif

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

#define FS        8000.0    /* 抽样率 Hz（电话语音标准 8 kHz） */
#define N_SIG     16000     /* 仿真样点数（约 2 s 信号） */
#define F0        440.0     /* 单音信号频率 Hz */
#define AMP_FULL  1.0       /* 满幅正弦幅度 */
#define AMP_SMALL 0.1       /* 小信号幅度 */
#define CSV_NAME  "pcm_results.csv"   /* 结果导出文件 */

/* A 律 13 折线分段门限（归一化到 [-1,1]） */
static const double THR[8] = {
    0.0, 1.0 / 64, 2.0 / 64, 4.0 / 64,
    8.0 / 64, 16.0 / 64, 32.0 / 64, 1.0
};

/* 生成单音正弦 */
static void gen_sine(double *x, int n, double amp)
{
    int k;
    for (k = 0; k < n; k++)
        x[k] = amp * sin(2.0 * M_PI * F0 * k / FS);
}

/* 可移植四舍五入：用 C89 的 floor/ceil 实现，避开 MSVC 老版本未声明的 C99 round() */
static double util_round(double v)
{
    if (v >= 0.0) return floor(v + 0.5);
    return ceil(v - 0.5);
}

/* 均匀量化：步长 step，输出归到最近量化电平 */
static double uniform_quant(double v, double step)
{
    double q = util_round(v / step) * step;
    if (q >  1.0 - step / 2.0) q =  1.0 - step / 2.0;
    if (q < -1.0 + step / 2.0) q = -1.0 + step / 2.0;
    return q;
}

/* 计算信噪比 SQNR = 信号功率 / 量化噪声功率（dB） */
static double sqnr(const double *x, const double *q, int n)
{
    double sp = 0.0, ep = 0.0;
    int k;
    for (k = 0; k < n; k++) {
        sp += x[k] * x[k];
        ep += (x[k] - q[k]) * (x[k] - q[k]);
    }
    return 10.0 * log10((sp / n) / (ep / n));
}

/* A 律压扩：编码为 8 比特（1 符号 + 3 段落 + 4 电平） */
static int alaw_compress(double v)
{
    int sign = v >= 0.0 ? 1 : 0;
    double mag = fabs(v);
    int seg = 0, s, level;
    double lo, hi, step;
    if (mag > 1.0) mag = 1.0;
    for (s = 0; s < 7; s++)
        if (mag >= THR[s]) seg = s;
    lo = THR[seg]; hi = THR[seg + 1]; step = (hi - lo) / 16.0;
    level = (int)((mag - lo) / step);
    if (level < 0) level = 0;
    if (level > 15) level = 15;
    return (sign << 7) | (seg << 4) | level;
}

/* A 律译码：由编码字节恢复重建电平（取段内量化电平中点） */
static double alaw_expand(int byte)
{
    int sign = (byte >> 7) & 1;
    int seg  = (byte >> 4) & 7;
    int level = byte & 15;
    double lo = THR[seg], hi = THR[seg + 1];
    double step = (hi - lo) / 16.0;
    double mag = lo + (level + 0.5) * step;
    return sign ? mag : -mag;
}

/* 控制台字符条形图：每 5 dB 绘制一个 '#' */
static void print_bar(double db)
{
    int n = (int)(db / 5.0);
    int i;
    printf("  |");
    for (i = 0; i < n; i++) printf("#");
    printf(" %.1f dB\n", db);
}

int main(void)
{
    static double x[N_SIG], q[N_SIG];
    FILE *csv;
    char cwd[1024];
    int bits, k;

    printf("==== PCM 脉冲编码调制与量化信噪比仿真 ====\n");
    printf("抽样率 %.0f Hz，单音 %.0f Hz，样点数 %d\n\n", FS, F0, N_SIG);

    csv = fopen(CSV_NAME, "w");
    if (csv == NULL) {
        printf("警告：无法创建 %s（%s），结果仅在控制台输出。\n",
               CSV_NAME, strerror(errno));
    } else {
        if (PCM_GETCWD(cwd, sizeof(cwd)) != NULL)
            printf("CSV 输出目录：%s，文件名：%s\n", cwd, CSV_NAME);
        fprintf(csv, "group,bits,sqnr_theory_dB,sqnr_sim_dB,rate_kbps\n");
    }

    /* 1. 满幅正弦：均匀量化，不同编码位数 */
    gen_sine(x, N_SIG, AMP_FULL);
    printf("表 1  均匀量化 SQNR（满幅正弦）\n");
    printf("%-6s %-14s %-14s %-12s\n", "位数N", "理论SQNR(dB)", "仿真SQNR(dB)", "码率(kbps)");
    for (bits = 4; bits <= 12; bits += 2) {
        double step = 2.0 / ((double)(1 << bits));
        double theory = 6.02 * bits + 1.76;
        double sim;
        double rate = bits * FS / 1000.0;
        for (k = 0; k < N_SIG; k++)
            q[k] = uniform_quant(x[k], step);
        sim = sqnr(x, q, N_SIG);
        printf("%-6d %-14.2f %-14.2f %-12.0f\n", bits, theory, sim, rate);
        print_bar(sim);
        if (csv != NULL)
            fprintf(csv, "uniform,%d,%.2f,%.2f,%.0f\n", bits, theory, sim, rate);
    }

    /* 2. A 律 8 比特压扩：满幅信号 */
    {
        double ep = 0.0, sp = 0.0, s;
        for (k = 0; k < N_SIG; k++) {
            int code = alaw_compress(x[k]);
            double xr = alaw_expand(code);
            q[k] = xr;
            sp += x[k] * x[k];
            ep += (x[k] - xr) * (x[k] - xr);
        }
        s = 10.0 * log10((sp / N_SIG) / (ep / N_SIG));
        printf("\nA 律 8 比特压扩（满幅）：仿真 SQNR = %.2f dB，码率 %.0f kbps\n",
               s, 8.0 * FS / 1000.0);
        if (csv != NULL)
            fprintf(csv, "alaw_full,8,,%.2f,%.0f\n", s, 8.0 * FS / 1000.0);
    }

    /* 3. 小信号对比：均匀 8 比特 vs A 律 8 比特 */
    gen_sine(x, N_SIG, AMP_SMALL);
    {
        double step = 2.0 / 256.0, sp = 0.0, ep_u = 0.0, ep_a = 0.0;
        double sq_u, sq_a;
        for (k = 0; k < N_SIG; k++) {
            double qu = uniform_quant(x[k], step);
            double qa = alaw_expand(alaw_compress(x[k]));
            sp += x[k] * x[k];
            ep_u += (x[k] - qu) * (x[k] - qu);
            ep_a += (x[k] - qa) * (x[k] - qa);
        }
        sq_u = 10.0 * log10((sp / N_SIG) / (ep_u / N_SIG));
        sq_a = 10.0 * log10((sp / N_SIG) / (ep_a / N_SIG));
        printf("\n小信号(幅度 %.1f)对比：均匀 8 bit %.2f dB，A 律 8 bit %.2f dB\n",
               AMP_SMALL, sq_u, sq_a);
        printf("结论：压扩以牺牲满幅动态为代价，明显改善小信号的量化信噪比。\n");
        if (csv != NULL) {
            fprintf(csv, "uniform8_small,8,,%.2f,64\n", sq_u);
            fprintf(csv, "alaw8_small,8,,%.2f,64\n", sq_a);
        }
    }

    if (csv != NULL) {
        fclose(csv);
        printf("\n结果已写入 %s，可用 Excel 打开绘制 SQNR 曲线与对比柱状图。\n", CSV_NAME);
    }

    return 0;
}
