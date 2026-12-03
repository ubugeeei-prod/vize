
<stdin>:	file format elf64-x86-64

Disassembly of section .text:

00000000004b2c90 <vize_l4::lang::tsrx::dom::module>:
  4b2c90:      	pushq	%rbp
  4b2c91:      	pushq	%r15
  4b2c93:      	pushq	%r14
  4b2c95:      	pushq	%r13
  4b2c97:      	pushq	%r12
  4b2c99:      	pushq	%rbx
  4b2c9a:      	subq	$0x838, %rsp            # imm = 0x838
  4b2ca1:      	movq	%rdx, %r14
  4b2ca4:      	movq	%rsi, 0x68(%rsp)
  4b2ca9:      	movq	%rdi, 0x50(%rsp)
  4b2cae:      	movq	0x28(%rdx), %rax
  4b2cb2:      	movq	%rax, 0x8(%rsp)
  4b2cb7:      	movq	0x30(%rdx), %rax
  4b2cbb:      	movq	%rax, 0x18(%rsp)
  4b2cc0:      	movq	$0x0, 0x5f8(%rsp)
  4b2ccc:      	movq	0x8(%rcx), %r12
  4b2cd0:      	movq	%rcx, 0xa0(%rsp)
  4b2cd8:      	movq	0x10(%rcx), %rbx
  4b2cdc:      	leaq	0x6b0(%rsp), %rdi
  4b2ce4:      	leaq	0x5f8(%rsp), %r8
  4b2cec:      	movq	%rdx, %rsi
  4b2cef:      	movq	%r12, %rdx
  4b2cf2:      	movq	%rbx, %rcx
  4b2cf5:      	callq	0x417190 <vize_l4::lang::tsrx::component::collect>
  4b2cfa:      	cmpq	$-0x1, 0x6b0(%rsp)
  4b2d03:      	movq	%r12, 0x10(%rsp)
  4b2d08:      	je	0x4b2e00 <vize_l4::lang::tsrx::dom::module+0x170>
  4b2d0e:      	movq	%r14, 0x60(%rsp)
  4b2d13:      	movq	0x6c0(%rsp), %rax
  4b2d1b:      	movups	0x6b0(%rsp), %xmm0
  4b2d23:      	movaps	%xmm0, 0x110(%rsp)
  4b2d2b:      	movq	%rax, 0x120(%rsp)
  4b2d33:      	movq	0x5f8(%rsp), %rax
  4b2d3b:      	movq	0x600(%rsp), %rcx
  4b2d43:      	movq	0x608(%rsp), %rdx
  4b2d4b:      	movups	0x610(%rsp), %xmm0
  4b2d53:      	movups	%xmm0, 0x260(%rsp)
  4b2d5b:      	movups	0x620(%rsp), %xmm0
  4b2d63:      	movups	%xmm0, 0x270(%rsp)
  4b2d6b:      	movdqu	0x630(%rsp), %xmm0
  4b2d74:      	movq	0x640(%rsp), %rsi
  4b2d7c:      	movq	%rsi, 0x290(%rsp)
  4b2d84:      	xorl	%r15d, %r15d
  4b2d87:      	cmpq	$0x2, %rax
  4b2d8b:      	movl	$0x0, %esi
  4b2d90:      	cmovaeq	%rax, %rsi
  4b2d94:      	cmovaeq	%rdx, %rax
  4b2d98:      	cmovaeq	%r15, %rdx
  4b2d9c:      	movdqu	%xmm0, 0x280(%rsp)
  4b2da5:      	movq	%rsi, 0x248(%rsp)
  4b2dad:      	movq	%rcx, 0x250(%rsp)
  4b2db5:      	movq	%rdx, 0x258(%rsp)
  4b2dbd:      	movq	$0x0, 0x298(%rsp)
  4b2dc9:      	movq	%rax, 0x2a0(%rsp)
  4b2dd1:      	movq	0x120(%rsp), %r14
  4b2dd9:      	testq	%r14, %r14
  4b2ddc:      	je	0x4b2eb2 <vize_l4::lang::tsrx::dom::module+0x222>
  4b2de2:      	imulq	$0x78, %r14, %r15
  4b2de6:      	movq	%r15, %rdi
  4b2de9:      	callq	*0x499c9(%rip)          # 0x4fc7b8 <writev+0x4fc7b8>
  4b2def:      	testq	%rax, %rax
  4b2df2:      	je	0x4b5892 <vize_l4::lang::tsrx::dom::module+0x2c02>
  4b2df8:      	movq	%rax, %rdi
  4b2dfb:      	jmp	0x4b2eb7 <vize_l4::lang::tsrx::dom::module+0x227>
  4b2e00:      	movl	0x6b8(%rsp), %esi
  4b2e07:      	movl	0x6bc(%rsp), %edx
  4b2e0e:      	movl	0x6c0(%rsp), %ecx
  4b2e15:      	leaq	0x3a0(%rsp), %rdi
  4b2e1d:      	callq	0x4d2200 <<vize_l4::lang::tsrx::Failure>::emit>
  4b2e22:      	movq	0x3b0(%rsp), %rax
  4b2e2a:      	movdqu	0x3a0(%rsp), %xmm0
  4b2e33:      	movdqa	%xmm0, 0x550(%rsp)
  4b2e3c:      	movq	%rax, 0x560(%rsp)
  4b2e44:      	movq	0x50(%rsp), %rcx
  4b2e49:      	movq	%rax, 0x18(%rcx)
  4b2e4d:      	movdqu	%xmm0, 0x8(%rcx)
  4b2e52:      	movq	$0x1, (%rcx)
  4b2e59:      	leaq	0x5f8(%rsp), %rdi
  4b2e61:      	callq	0x48a6d0 <<smallvec::SmallVec<[vize_l4::lang::tsrx::names::Names; 1]> as core::ops::drop::Drop>::drop>
  4b2e66:      	testq	%rbx, %rbx
  4b2e69:      	je	0x4b2e98 <vize_l4::lang::tsrx::dom::module+0x208>
  4b2e6b:      	movl	$0x1, %r15d
  4b2e71:      	subq	%rbx, %r15
  4b2e74:      	movq	%r12, %r14
  4b2e77:      	nopw	(%rax,%rax)
  4b2e80:      	movq	%r14, %rdi
  4b2e83:      	callq	0x421140 <core::ptr::drop_glue::<vize_l2::lang::tsrx::TsrxRegion> (.llvm.17427008784645220122)>
  4b2e88:      	addq	$0x120, %r14            # imm = 0x120
  4b2e8f:      	incq	%r15
  4b2e92:      	cmpq	$0x1, %r15
  4b2e96:      	jne	0x4b2e80 <vize_l4::lang::tsrx::dom::module+0x1f0>
  4b2e98:      	movq	0xa0(%rsp), %rax
  4b2ea0:      	cmpq	$0x0, (%rax)
  4b2ea4:      	je	0x4b582e <vize_l4::lang::tsrx::dom::module+0x2b9e>
  4b2eaa:      	movq	%r12, %rdi
  4b2ead:      	jmp	0x4b5828 <vize_l4::lang::tsrx::dom::module+0x2b98>
  4b2eb2:      	movl	$0x8, %edi
  4b2eb7:      	leaq	0x250(%rsp), %rax
  4b2ebf:      	movq	%rax, 0x138(%rsp)
  4b2ec7:      	movabsq	$-0x7fffffffffffffff, %rax # imm = 0x8000000000000001
  4b2ed1:      	movq	%rax, 0xc8(%rsp)
  4b2ed9:      	movq	%r14, 0x78(%rsp)
  4b2ede:      	movq	%rdi, 0x80(%rsp)
  4b2ee6:      	movq	$0x0, 0x88(%rsp)
  4b2ef2:      	movq	0x118(%rsp), %rcx
  4b2efa:      	leaq	(%rcx,%r15), %rdx
  4b2efe:      	movq	0xa0(%rsp), %rax
  4b2f06:      	movq	(%rax), %r13
  4b2f09:      	movq	%rbx, %rax
  4b2f0c:      	shlq	$0x5, %rax
  4b2f10:      	leaq	(%rax,%rax,8), %rax
  4b2f14:      	leaq	(%r12,%rax), %rsi
  4b2f18:      	pxor	%xmm0, %xmm0
  4b2f1c:      	movdqu	%xmm0, 0x100(%rsp)
  4b2f25:      	movq	%rcx, 0x40(%rsp)
  4b2f2a:      	movq	%rcx, 0xd0(%rsp)
  4b2f32:      	movq	%rdx, 0xd8(%rsp)
  4b2f3a:      	movq	%r12, 0xe0(%rsp)
  4b2f42:      	movq	%r12, 0xe8(%rsp)
  4b2f4a:      	movq	%r13, 0xf0(%rsp)
  4b2f52:      	movq	%rsi, 0xf8(%rsp)
  4b2f5a:      	testq	%r15, %r15
  4b2f5d:      	je	0x4b39b9 <vize_l4::lang::tsrx::dom::module+0xd29>
  4b2f63:      	testq	%rbx, %rbx
  4b2f66:      	je	0x4b39c7 <vize_l4::lang::tsrx::dom::module+0xd37>
  4b2f6c:      	movq	%rdi, 0x98(%rsp)
  4b2f74:      	movq	%rdx, 0x398(%rsp)
  4b2f7c:      	movq	%rsi, 0x130(%rsp)
  4b2f84:      	movq	%rax, 0x58(%rsp)
  4b2f89:      	movq	%r13, 0x48(%rsp)
  4b2f8e:      	leaq	0x140(%rsp), %rax
  4b2f96:      	movq	%rax, %xmm0
  4b2f9b:      	pshufd	$0x44, %xmm0, %xmm0     # xmm0 = xmm0[0,1,0,1]
  4b2fa0:      	movdqa	-0x46e1e8(%rip), %xmm1  # 0x44dc0 <anon.f66c6e6888ea2b1cca1a5c4361b958af.107.llvm.12275184915822609776+0x30>
  4b2fa8:      	paddq	%xmm0, %xmm1
  4b2fac:      	movdqa	%xmm1, 0x380(%rsp)
  4b2fb5:      	paddq	-0x46ebbd(%rip), %xmm0  # 0x44400 <anon.f60018f609d78f66defa26c105c9bb61.8.llvm.16824238009372625159+0x50>
  4b2fbd:      	movdqa	%xmm0, 0x230(%rsp)
  4b2fc6:      	addq	$-0x78, %r15
  4b2fca:      	movq	%r15, 0x90(%rsp)
  4b2fd2:      	xorl	%ebp, %ebp
  4b2fd4:      	xorl	%eax, %eax
  4b2fd6:      	movq	$0x0, 0x28(%rsp)
  4b2fdf:      	movq	$0x0, 0x30(%rsp)
  4b2fe8:      	movq	%r12, %r14
  4b2feb:      	movq	0x10(%rsp), %r12
  4b2ff0:      	movq	(%r12,%rax), %rbx
  4b2ff4:      	cmpq	$-0x1, %rbx
  4b2ff8:      	je	0x4b4174 <vize_l4::lang::tsrx::dom::module+0x14e4>
  4b2ffe:      	movq	%rax, 0x20(%rsp)
  4b3003:      	leaq	(%r12,%rax), %rsi
  4b3007:      	addq	$0x8, %rsi
  4b300b:      	movl	$0x118, %edx            # imm = 0x118
  4b3010:      	leaq	0x6b8(%rsp), %rdi
  4b3018:      	callq	*0x497ba(%rip)          # 0x4fc7d8 <writev+0x4fc7d8>
  4b301e:      	movq	%rbx, 0x6b0(%rsp)
  4b3026:      	movq	0x40(%rsp), %r15
  4b302b:      	movq	0x48(%r15,%rbp), %rax
  4b3030:      	movl	0x7c0(%rsp), %edx
  4b3037:      	movl	0x7c4(%rsp), %ecx
  4b303e:      	cmpl	%edx, 0x10(%rax)
  4b3041:      	jne	0x4b3f92 <vize_l4::lang::tsrx::dom::module+0x1302>
  4b3047:      	cmpl	%ecx, 0x14(%rax)
  4b304a:      	jne	0x4b3f92 <vize_l4::lang::tsrx::dom::module+0x1302>
  4b3050:      	leaq	(%r15,%rbp), %rbx
  4b3054:      	movabsq	$-0x7fffffffffffffff, %rax # imm = 0x8000000000000001
  4b305e:      	decq	%rax
  4b3061:      	cmpq	%rax, (%rbx)
  4b3064:      	jne	0x4b30a0 <vize_l4::lang::tsrx::dom::module+0x410>
  4b3066:      	leaq	0x1e8(%rsp), %rdi
  4b306e:      	movq	0x60(%rsp), %rsi
  4b3073:      	movq	%rbx, %rdx
  4b3076:      	callq	0x47f2e0 <<vize_l4::lang::tsrx::names::Names>::of_component>
  4b307b:      	leaq	0x140(%rsp), %r12
  4b3083:      	cmpq	$0x0, 0x68(%r15,%rbp)
  4b3089:      	jne	0x4b314e <vize_l4::lang::tsrx::dom::module+0x4be>
  4b308f:      	jmp	0x4b3133 <vize_l4::lang::tsrx::dom::module+0x4a3>
  4b3094:      	nopw	%cs:(%rax,%rax)
  4b30a0:      	movq	0x298(%rsp), %rsi
  4b30a8:      	cmpq	0x2a0(%rsp), %rsi
  4b30b0:      	leaq	0x140(%rsp), %r12
  4b30b8:      	je	0x4b464b <vize_l4::lang::tsrx::dom::module+0x19bb>
  4b30be:      	leaq	0x1(%rsi), %rax
  4b30c2:      	movq	%rax, 0x298(%rsp)
  4b30ca:      	cmpq	$0x2, 0x248(%rsp)
  4b30d3:      	leaq	0x250(%rsp), %rax
  4b30db:      	jb	0x4b30e5 <vize_l4::lang::tsrx::dom::module+0x455>
  4b30dd:      	movq	0x250(%rsp), %rax
  4b30e5:      	leaq	(%rsi,%rsi,8), %rcx
  4b30e9:      	movq	(%rax,%rcx,8), %rdx
  4b30ed:      	movq	0x40(%rax,%rcx,8), %rsi
  4b30f2:      	leaq	0x1f0(%rsp), %rdi
  4b30fa:      	movq	%rsi, 0x38(%rdi)
  4b30fe:      	movups	0x30(%rax,%rcx,8), %xmm0
  4b3103:      	movups	%xmm0, 0x28(%rdi)
  4b3107:      	movups	0x20(%rax,%rcx,8), %xmm0
  4b310c:      	movups	%xmm0, 0x18(%rdi)
  4b3110:      	movq	0x18(%rax,%rcx,8), %rsi
  4b3115:      	movq	%rsi, 0x10(%rdi)
  4b3119:      	movdqu	0x8(%rax,%rcx,8), %xmm0
  4b311f:      	movdqu	%xmm0, (%rdi)
  4b3123:      	movq	%rdx, 0x1e8(%rsp)
  4b312b:      	cmpq	$0x0, 0x68(%r15,%rbp)
  4b3131:      	jne	0x4b314e <vize_l4::lang::tsrx::dom::module+0x4be>
  4b3133:      	movq	0x48(%r15,%rbp), %rax
  4b3138:      	cmpl	$0x2, (%rax)
  4b313b:      	jne	0x4b4585 <vize_l4::lang::tsrx::dom::module+0x18f5>
  4b3141:      	movq	0x8(%rax), %rcx
  4b3145:      	cmpl	$-0x1, (%rcx)
  4b3148:      	je	0x4b4585 <vize_l4::lang::tsrx::dom::module+0x18f5>
  4b314e:      	leaq	0x308(%rsp), %rdi
  4b3156:      	leaq	0x1e8(%rsp), %rsi
  4b315e:      	callq	0x47f450 <<vize_l4::lang::tsrx::names::Names>::free>
  4b3163:      	movq	0x310(%rsp), %rdx
  4b316b:      	movq	0x318(%rsp), %rax
  4b3173:      	movq	%rbx, 0x550(%rsp)
  4b317b:      	shlq	$0x4, %rax
  4b317f:      	addq	%rdx, %rax
  4b3182:      	movq	%rdx, 0x140(%rsp)
  4b318a:      	movq	%rax, 0x148(%rsp)
  4b3192:      	leaq	0x550(%rsp), %rcx
  4b319a:      	movq	%rcx, 0x150(%rsp)
  4b31a2:      	movq	%rdx, 0xb0(%rsp)
  4b31aa:      	movq	%rdx, 0x3a0(%rsp)
  4b31b2:      	movq	%rax, 0x3a8(%rsp)
  4b31ba:      	movq	%rbx, 0x3b0(%rsp)
  4b31c2:      	leaq	0x660(%rsp), %rdi
  4b31ca:      	movq	%r12, %rsi
  4b31cd:      	leaq	0x3a0(%rsp), %r13
  4b31d5:      	movq	%r13, %rdx
  4b31d8:      	movl	$0x1, %ecx
  4b31dd:      	callq	0x4703d0 <<vize_l4::targets::dom::artifact::options::BindingTable>::new::<core::iter::adapters::map::Map<core::slice::iter::Iter<&str>, vize_l4::lang::tsrx::dom::bindings::{closure#1}>, core::iter::adapters::filter_map::FilterMap<core::slice::iter::Iter<&str>, vize_l4::lang::tsrx::dom::bindings::{closure#2}>>>
  4b31e2:      	movl	0x7b8(%rsp), %ebx
  4b31e9:      	movl	$0x108, %edx            # imm = 0x108
  4b31ee:      	movq	%r13, %rdi
  4b31f1:      	leaq	0x6b0(%rsp), %rsi
  4b31f9:      	callq	*0x495d9(%rip)          # 0x4fc7d8 <writev+0x4fc7d8>
  4b31ff:      	movq	0x68(%rsp), %rax
  4b3204:      	movq	%rax, 0x4d8(%rsp)
  4b320c:      	movl	%ebx, 0x4ec(%rsp)
  4b3213:      	movq	$0x0, 0x4a8(%rsp)
  4b321f:      	movq	$0x8, 0x4b0(%rsp)
  4b322b:      	leaq	0x4a8(%rsp), %rax
  4b3233:      	pxor	%xmm0, %xmm0
  4b3237:      	movdqu	%xmm0, 0x10(%rax)
  4b323c:      	movq	$0x8, 0x4c8(%rsp)
  4b3248:      	movq	$0x0, 0x4d0(%rsp)
  4b3254:      	movl	$0x0, 0x40(%rax)
  4b325b:      	movq	$0x1000000, 0x38(%rax)  # imm = 0x1000000
  4b3263:      	movq	$0x0, 0x140(%rsp)
  4b326f:      	movq	$0x8, 0x148(%rsp)
  4b327b:      	movq	$0x0, 0x150(%rsp)
  4b3287:      	movb	$0x0, 0x158(%rsp)
  4b328f:      	movups	0x48dea(%rip), %xmm0    # 0x4fc080 <anon.314badc08f0abbecfddbbdd4babbae69.4.llvm.17802825556263615916+0x10>
  4b3296:      	leaq	0x188(%rsp), %rax
  4b329e:      	movups	%xmm0, 0x10(%rax)
  4b32a2:      	movups	0x48dc7(%rip), %xmm1    # 0x4fc070 <anon.314badc08f0abbecfddbbdd4babbae69.4.llvm.17802825556263615916>
  4b32a9:      	movups	%xmm1, (%rax)
  4b32ac:      	movups	%xmm0, 0x30(%rax)
  4b32b0:      	movups	%xmm1, 0x20(%rax)
  4b32b4:      	movups	%xmm0, 0x50(%rax)
  4b32b8:      	movups	%xmm1, 0x40(%rax)
  4b32bc:      	movq	$-0x1, 0x160(%rsp)
  4b32c8:      	movzbl	0x4a0(%rsp), %eax
  4b32d0:      	movl	%eax, %ecx
  4b32d2:      	shrl	%ecx
  4b32d4:      	andl	$0x2, %ecx
  4b32d7:      	shrl	$0x2, %eax
  4b32da:      	andl	$0x4, %eax
  4b32dd:      	orl	%ecx, %eax
  4b32df:      	imulq	$0xa8, %rax, %rax
  4b32e6:      	leaq	0x44ebb(%rip), %rdx     # 0x4f81a8 <vize_l1_to_l2::pass::plan::PLANS (.llvm.974763396064454379)>
  4b32ed:      	leaq	(%rdx,%rax), %rcx
  4b32f1:      	movq	0xa0(%rax,%rdx), %rax
  4b32f9:      	leaq	-0x436cc0(%rip), %rdx   # 0x7c640 <anon.f659cea20f745761d2b486e7610a0cc1.0.llvm.974763396064454379>
  4b3300:      	movq	%rdx, 0x320(%rsp)
  4b3308:      	movq	$0x2, 0x328(%rsp)
  4b3314:      	movq	%rcx, 0x330(%rsp)
  4b331c:      	movq	%rax, 0x338(%rsp)
  4b3324:      	movq	%r12, 0x2a8(%rsp)
  4b332c:      	movaps	0x380(%rsp), %xmm0
  4b3334:      	movups	%xmm0, 0x2c0(%rsp)
  4b333c:      	movaps	0x230(%rsp), %xmm0
  4b3344:      	movups	%xmm0, 0x2b0(%rsp)
  4b334c:      	movq	%r13, 0x2d0(%rsp)
  4b3354:      	leaq	0x3f(%rsp), %rsi
  4b3359:      	movq	%rsi, 0x2d8(%rsp)
  4b3361:      	leaq	0x320(%rsp), %rdi
  4b3369:      	leaq	0x2a8(%rsp), %r13
  4b3371:      	movq	%r13, %rdx
  4b3374:      	callq	0x4007a0 <vize_l0::pass::observer::run_pipeline_remarked::<vize_l0::pass::observer::NoObserver, vize_l1_to_l2::pass::run_transform_with_pass_hook<vize_l0::pass::observer::NoObserver, vize_l1_to_l2::pass::run_transform_with_profile<vize_l0::pass::observer::NoObserver>::{closure#0}>::{closure#0}>>
  4b3379:      	testq	%rax, %rax
  4b337c:      	je	0x4b3426 <vize_l4::lang::tsrx::dom::module+0x796>
  4b3382:      	movq	%rdx, (%rsp)
  4b3386:      	movq	%r13, %rdi
  4b3389:      	movq	0x4bcf0(%rip), %rsi     # 0x4ff080 <writev+0x4ff080>
  4b3390:      	movl	$0x2, %edx
  4b3395:      	xorl	%ecx, %ecx
  4b3397:      	xorl	%r8d, %r8d
  4b339a:      	movq	%rax, %r9
  4b339d:      	callq	0x37c840 <<vize_l0::diag::Diagnostic>::legacy_error::<&str>>
  4b33a2:      	movq	0x4b8(%rsp), %rbx
  4b33aa:      	cmpq	0x4a8(%rsp), %rbx
  4b33b2:      	jne	0x4b33c2 <vize_l4::lang::tsrx::dom::module+0x732>
  4b33b4:      	leaq	0x4a8(%rsp), %rdi
  4b33bc:      	callq	*0x4bcfe(%rip)          # 0x4ff0c0 <writev+0x4ff0c0>
  4b33c2:      	movq	0x4b0(%rsp), %rax
  4b33ca:      	imulq	$0x58, %rbx, %rcx
  4b33ce:      	movq	0x2f8(%rsp), %rdx
  4b33d6:      	movq	%rdx, 0x50(%rax,%rcx)
  4b33db:      	movups	0x2e8(%rsp), %xmm0
  4b33e3:      	movups	%xmm0, 0x40(%rax,%rcx)
  4b33e8:      	movups	0x2a8(%rsp), %xmm0
  4b33f0:      	movups	0x2b8(%rsp), %xmm1
  4b33f8:      	movups	0x2c8(%rsp), %xmm2
  4b3400:      	movups	0x2d8(%rsp), %xmm3
  4b3408:      	movups	%xmm3, 0x30(%rax,%rcx)
  4b340d:      	movups	%xmm2, 0x20(%rax,%rcx)
  4b3412:      	movups	%xmm1, 0x10(%rax,%rcx)
  4b3417:      	movups	%xmm0, (%rax,%rcx)
  4b341b:      	incq	%rbx
  4b341e:      	movq	%rbx, 0x4b8(%rsp)
  4b3426:      	movl	$0xa8, %edx
  4b342b:      	leaq	0x550(%rsp), %rbx
  4b3433:      	movq	%rbx, %rdi
  4b3436:      	movq	%r12, %rsi
  4b3439:      	callq	*0x49399(%rip)          # 0x4fc7d8 <writev+0x4fc7d8>
  4b343f:      	movups	0x30(%r15,%rbp), %xmm0
  4b3445:      	leaq	-0x429c1b(%rip), %rax   # 0x89831 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x5a1>
  4b344c:      	movq	%rax, 0x170(%rsp)
  4b3454:      	movq	$0x3, 0x178(%rsp)
  4b3460:      	leaq	-0x429c33(%rip), %rax   # 0x89834 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x5a4>
  4b3467:      	movq	%rax, 0x180(%rsp)
  4b346f:      	movq	$0x3, 0x188(%rsp)
  4b347b:      	movups	%xmm0, 0x140(%rsp)
  4b3483:      	movq	$0x0, 0x150(%rsp)
  4b348f:      	movq	$0x0, 0x160(%rsp)
  4b349b:      	movabsq	$0x10001000101, %rax    # imm = 0x10001000101
  4b34a5:      	movq	%rax, 0x1b0(%rsp)
  4b34ad:      	movq	$0x8, 0x190(%rsp)
  4b34b9:      	leaq	0x188(%rsp), %rax
  4b34c1:      	xorps	%xmm0, %xmm0
  4b34c4:      	movups	%xmm0, 0x10(%rax)
  4b34c8:      	leaq	0x660(%rsp), %rax
  4b34d0:      	movq	%rax, 0x1a8(%rsp)
  4b34d8:      	movq	%r13, %rdi
  4b34db:      	leaq	0x3a0(%rsp), %rsi
  4b34e3:      	movq	%rbx, %rdx
  4b34e6:      	movq	%r12, %rcx
  4b34e9:      	callq	0x402800 <vize_l4::targets::dom::artifact::run::emit_dom_with_options::<alloc::vec::Vec<vize_l2::provenance::ProvenanceRecord>>>
  4b34ee:      	movzbl	0x307(%rsp), %eax
  4b34f6:      	cmpb	$-0x1, %al
  4b34f8:      	je	0x4b419d <vize_l4::lang::tsrx::dom::module+0x150d>
  4b34fe:      	movups	0x2f7(%rsp), %xmm0
  4b3506:      	movups	%xmm0, 0x81f(%rsp)
  4b350e:      	movups	0x2e8(%rsp), %xmm0
  4b3516:      	movaps	%xmm0, 0x810(%rsp)
  4b351e:      	movups	0x2a8(%rsp), %xmm0
  4b3526:      	movups	0x2b8(%rsp), %xmm1
  4b352e:      	movups	0x2c8(%rsp), %xmm2
  4b3536:      	movups	0x2d8(%rsp), %xmm3
  4b353e:      	movaps	%xmm0, 0x4f0(%rsp)
  4b3546:      	movaps	%xmm1, 0x500(%rsp)
  4b354e:      	movaps	%xmm2, 0x510(%rsp)
  4b3556:      	movaps	%xmm3, 0x520(%rsp)
  4b355e:      	movaps	0x810(%rsp), %xmm0
  4b3566:      	movaps	%xmm0, 0x530(%rsp)
  4b356e:      	movups	0x81f(%rsp), %xmm0
  4b3576:      	movups	%xmm0, 0x53f(%rsp)
  4b357e:      	movups	0x53f(%rsp), %xmm0
  4b3586:      	movups	%xmm0, 0x36f(%rsp)
  4b358e:      	movaps	0x530(%rsp), %xmm0
  4b3596:      	movaps	%xmm0, 0x360(%rsp)
  4b359e:      	movaps	0x4f0(%rsp), %xmm0
  4b35a6:      	movaps	0x500(%rsp), %xmm1
  4b35ae:      	movaps	0x510(%rsp), %xmm2
  4b35b6:      	movaps	0x520(%rsp), %xmm3
  4b35be:      	movaps	%xmm3, 0x350(%rsp)
  4b35c6:      	movaps	%xmm2, 0x340(%rsp)
  4b35ce:      	movaps	%xmm1, 0x330(%rsp)
  4b35d6:      	movaps	%xmm0, 0x320(%rsp)
  4b35de:      	movb	%al, 0x37f(%rsp)
  4b35e5:      	movq	%rax, %rbx
  4b35e8:      	movq	0x358(%rsp), %rax
  4b35f0:      	movzbl	0x367(%rsp), %esi
  4b35f8:      	leaq	-0xc0(%rsi), %rcx
  4b35ff:      	cmpq	$0x18, %rcx
  4b3603:      	movl	$0x18, %edx
  4b3608:      	cmovaeq	%rdx, %rcx
  4b360c:      	movq	%rsi, 0xc0(%rsp)
  4b3614:      	cmpq	$0xd8, %rsi
  4b361b:      	cmovaeq	%rax, %rcx
  4b361f:      	cmpq	0x320(%rsp), %rcx
  4b3627:      	jne	0x4b422f <vize_l4::lang::tsrx::dom::module+0x159f>
  4b362d:      	movq	0x30(%rsp), %rax
  4b3632:      	orq	0x348(%rsp), %rax
  4b363a:      	movq	%rax, 0x30(%rsp)
  4b363f:      	leal	0x40(%rbx), %eax
  4b3642:      	movzbl	%al, %eax
  4b3645:      	cmpb	$0x18, %al
  4b3647:      	movl	$0x18, %ecx
  4b364c:      	cmovael	%ecx, %eax
  4b364f:      	movq	%rbx, 0xb8(%rsp)
  4b3657:      	cmpb	$-0x28, %bl
  4b365a:      	movq	0x368(%rsp), %rcx
  4b3662:      	leaq	0x368(%rsp), %r12
  4b366a:      	movzbl	%al, %r13d
  4b366e:      	cmovaeq	0x370(%rsp), %r13
  4b3677:      	movq	%rcx, 0xa8(%rsp)
  4b367f:      	cmovaeq	%rcx, %r12
  4b3683:      	movq	0x328(%rsp), %rax
  4b368b:      	movq	0x330(%rsp), %rcx
  4b3693:      	movq	0x338(%rsp), %r15
  4b369b:      	movq	0x340(%rsp), %rdx
  4b36a3:      	movq	%rdx, 0x70(%rsp)
  4b36a8:      	movabsq	$0x5f202c7874635f28, %rdx # imm = 0x5F202C7874635F28
  4b36b2:      	movq	%rdx, 0x2a8(%rsp)
  4b36ba:      	movabsq	$0x3d20296568636163, %rdx # imm = 0x3D20296568636163
  4b36c4:      	movq	%rdx, 0x2b0(%rsp)
  4b36cc:      	movabsq	$-0x2cffffffff84dfc2, %rdx # imm = 0xD3000000007B203E
  4b36d6:      	movq	%rdx, 0x2b8(%rsp)
  4b36de:      	movq	%rcx, %rdx
  4b36e1:      	movl	$0x1, %esi
  4b36e6:      	subq	%rax, %rdx
  4b36e9:      	jb	0x4b3710 <vize_l4::lang::tsrx::dom::module+0xa80>
  4b36eb:      	cmpq	%r13, %rcx
  4b36ee:      	ja	0x4b3710 <vize_l4::lang::tsrx::dom::module+0xa80>
  4b36f0:      	cmpq	%r13, %rax
  4b36f3:      	je	0x4b3706 <vize_l4::lang::tsrx::dom::module+0xa76>
  4b36f5:      	testq	%rax, %rax
  4b36f8:      	je	0x4b3701 <vize_l4::lang::tsrx::dom::module+0xa71>
  4b36fa:      	cmpb	$-0x41, (%r12,%rax)
  4b36ff:      	jle	0x4b3710 <vize_l4::lang::tsrx::dom::module+0xa80>
  4b3701:      	cmpq	%r13, %rcx
  4b3704:      	jne	0x4b3714 <vize_l4::lang::tsrx::dom::module+0xa84>
  4b3706:      	addq	%r12, %rax
  4b3709:      	jmp	0x4b372e <vize_l4::lang::tsrx::dom::module+0xa9e>
  4b370b:      	nopl	(%rax,%rax)
  4b3710:      	xorl	%edx, %edx
  4b3712:      	jmp	0x4b3731 <vize_l4::lang::tsrx::dom::module+0xaa1>
  4b3714:      	addq	%r12, %rax
  4b3717:      	cmpb	$-0x40, (%r12,%rcx)
  4b371c:      	movl	$0x1, %ecx
  4b3721:      	cmovlq	%rcx, %rax
  4b3725:      	movl	$0x0, %ecx
  4b372a:      	cmovlq	%rcx, %rdx
  4b372e:      	movq	%rax, %rsi
  4b3731:      	leaq	0x2a8(%rsp), %rbx
  4b3739:      	movq	%rbx, %rdi
  4b373c:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b3741:      	movl	$0xa, %edx
  4b3746:      	movq	%rbx, %rdi
  4b3749:      	leaq	-0x429f19(%rip), %rsi   # 0x89837 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x5a7>
  4b3750:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b3755:      	movq	0x70(%rsp), %rax
  4b375a:      	movq	%rax, %rdx
  4b375d:      	movl	$0x1, %esi
  4b3762:      	subq	%r15, %rdx
  4b3765:      	jb	0x4b3790 <vize_l4::lang::tsrx::dom::module+0xb00>
  4b3767:      	cmpq	%r13, %rax
  4b376a:      	ja	0x4b3790 <vize_l4::lang::tsrx::dom::module+0xb00>
  4b376c:      	cmpq	%r13, %r15
  4b376f:      	je	0x4b3788 <vize_l4::lang::tsrx::dom::module+0xaf8>
  4b3771:      	testq	%r15, %r15
  4b3774:      	je	0x4b377d <vize_l4::lang::tsrx::dom::module+0xaed>
  4b3776:      	cmpb	$-0x41, (%r12,%r15)
  4b377b:      	jle	0x4b3790 <vize_l4::lang::tsrx::dom::module+0xb00>
  4b377d:      	cmpq	%r13, 0x70(%rsp)
  4b3782:      	jne	0x4b3963 <vize_l4::lang::tsrx::dom::module+0xcd3>
  4b3788:      	addq	%r15, %r12
  4b378b:      	movq	%r12, %rsi
  4b378e:      	jmp	0x4b3792 <vize_l4::lang::tsrx::dom::module+0xb02>
  4b3790:      	xorl	%edx, %edx
  4b3792:      	leaq	0x2a8(%rsp), %rbx
  4b379a:      	movq	%rbx, %rdi
  4b379d:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b37a2:      	movl	$0x2, %edx
  4b37a7:      	movq	%rbx, %rdi
  4b37aa:      	leaq	-0x429f70(%rip), %rsi   # 0x89841 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x5b1>
  4b37b1:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b37b6:      	movq	0x228(%rsp), %rax
  4b37be:      	movq	%rax, 0x180(%rsp)
  4b37c6:      	movups	0x1e8(%rsp), %xmm0
  4b37ce:      	movups	0x1f8(%rsp), %xmm1
  4b37d6:      	movups	0x208(%rsp), %xmm2
  4b37de:      	movups	0x218(%rsp), %xmm3
  4b37e6:      	movaps	%xmm3, 0x170(%rsp)
  4b37ee:      	movaps	%xmm2, 0x160(%rsp)
  4b37f6:      	movaps	%xmm1, 0x150(%rsp)
  4b37fe:      	movaps	%xmm0, 0x140(%rsp)
  4b3806:      	movq	0x318(%rsp), %rax
  4b380e:      	leaq	0x188(%rsp), %rcx
  4b3816:      	movq	%rax, 0x10(%rcx)
  4b381a:      	movups	0x308(%rsp), %xmm0
  4b3822:      	movups	%xmm0, (%rcx)
  4b3825:      	movq	0x2b8(%rsp), %rax
  4b382d:      	movq	%rax, 0x28(%rcx)
  4b3831:      	movups	0x2a8(%rsp), %xmm0
  4b3839:      	movups	%xmm0, 0x18(%rcx)
  4b383d:      	movq	0x28(%rsp), %rax
  4b3842:      	cmpq	0x78(%rsp), %rax
  4b3847:      	jne	0x4b3864 <vize_l4::lang::tsrx::dom::module+0xbd4>
  4b3849:      	leaq	0x78(%rsp), %rdi
  4b384e:      	callq	*0x4bcc4(%rip)          # 0x4ff518 <writev+0x4ff518>
  4b3854:      	movq	0x80(%rsp), %rax
  4b385c:      	movq	%rax, 0x98(%rsp)
  4b3864:      	movq	0x1b0(%rsp), %rax
  4b386c:      	movq	0x98(%rsp), %rcx
  4b3874:      	movq	%rax, 0x70(%rcx,%rbp)
  4b3879:      	movaps	0x1a0(%rsp), %xmm0
  4b3881:      	movups	%xmm0, 0x60(%rcx,%rbp)
  4b3886:      	movaps	0x190(%rsp), %xmm0
  4b388e:      	movups	%xmm0, 0x50(%rcx,%rbp)
  4b3893:      	movaps	0x180(%rsp), %xmm0
  4b389b:      	movups	%xmm0, 0x40(%rcx,%rbp)
  4b38a0:      	movdqa	0x140(%rsp), %xmm0
  4b38a9:      	movdqa	0x150(%rsp), %xmm1
  4b38b2:      	movaps	0x160(%rsp), %xmm2
  4b38ba:      	movaps	0x170(%rsp), %xmm3
  4b38c2:      	movups	%xmm3, 0x30(%rcx,%rbp)
  4b38c7:      	movups	%xmm2, 0x20(%rcx,%rbp)
  4b38cc:      	movdqu	%xmm1, 0x10(%rcx,%rbp)
  4b38d2:      	movdqu	%xmm0, (%rcx,%rbp)
  4b38d7:      	movq	0x28(%rsp), %rcx
  4b38dc:      	incq	%rcx
  4b38df:      	movq	%rcx, 0x28(%rsp)
  4b38e4:      	movq	%rcx, 0x88(%rsp)
  4b38ec:      	cmpb	$-0x28, 0xc0(%rsp)
  4b38f4:      	je	0x4b398a <vize_l4::lang::tsrx::dom::module+0xcfa>
  4b38fa:      	cmpb	$-0x28, 0xb8(%rsp)
  4b3902:      	je	0x4b39a6 <vize_l4::lang::tsrx::dom::module+0xd16>
  4b3908:      	leaq	0x550(%rsp), %rdi
  4b3910:      	callq	0x4ab9f0 <core::ptr::drop_glue::<vize_l2::analysis::pass_facts::L2Analyses>>
  4b3915:      	leaq	0x3a0(%rsp), %rdi
  4b391d:      	callq	0x4ab890 <core::ptr::drop_glue::<vize_l1_to_l2::lower::Lowered>>
  4b3922:      	addq	$0x120, %r14            # imm = 0x120
  4b3929:      	leaq	0x660(%rsp), %rdi
  4b3931:      	callq	0x4abce0 <core::ptr::drop_glue::<vize_l4::targets::dom::artifact::options::BindingTable>>
  4b3936:      	cmpq	%rbp, 0x90(%rsp)
  4b393e:      	je	0x4b453f <vize_l4::lang::tsrx::dom::module+0x18af>
  4b3944:      	movq	0x20(%rsp), %rax
  4b3949:      	addq	$0x120, %rax            # imm = 0x120
  4b394f:      	addq	$0x78, %rbp
  4b3953:      	cmpq	%rax, 0x58(%rsp)
  4b3958:      	jne	0x4b2feb <vize_l4::lang::tsrx::dom::module+0x35b>
  4b395e:      	jmp	0x4b455e <vize_l4::lang::tsrx::dom::module+0x18ce>
  4b3963:      	addq	%r12, %r15
  4b3966:      	movq	0x70(%rsp), %rax
  4b396b:      	cmpb	$-0x40, (%r12,%rax)
  4b3970:      	movl	$0x1, %eax
  4b3975:      	cmovlq	%rax, %r15
  4b3979:      	movl	$0x0, %eax
  4b397e:      	cmovlq	%rax, %rdx
  4b3982:      	movq	%r15, %rsi
  4b3985:      	jmp	0x4b3792 <vize_l4::lang::tsrx::dom::module+0xb02>
  4b398a:      	movq	0x350(%rsp), %rdi
  4b3992:      	callq	*0x48e30(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b3998:      	cmpb	$-0x28, 0xb8(%rsp)
  4b39a0:      	jne	0x4b3908 <vize_l4::lang::tsrx::dom::module+0xc78>
  4b39a6:      	movq	0xa8(%rsp), %rdi
  4b39ae:      	callq	*0x48e14(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b39b4:      	jmp	0x4b3908 <vize_l4::lang::tsrx::dom::module+0xc78>
  4b39b9:      	movq	$0x0, 0x30(%rsp)
  4b39c2:      	movq	%r12, %r14
  4b39c5:      	jmp	0x4b39ef <vize_l4::lang::tsrx::dom::module+0xd5f>
  4b39c7:      	movq	0x40(%rsp), %rax
  4b39cc:      	addq	$0x78, %rax
  4b39d0:      	movq	$0x0, 0x30(%rsp)
  4b39d9:      	movq	%r12, %r14
  4b39dc:      	movq	%rax, %rcx
  4b39df:      	movq	%rcx, 0xd0(%rsp)
  4b39e7:      	movq	%r14, 0xe8(%rsp)
  4b39ef:      	movq	%rsi, %rax
  4b39f2:      	subq	%r14, %rax
  4b39f5:      	movabsq	$-0x1c71c71c71c71c71, %rcx # imm = 0xE38E38E38E38E38F
  4b39ff:      	mulq	%rcx
  4b3a02:      	cmpq	%r14, %rsi
  4b3a05:      	je	0x4b3a38 <vize_l4::lang::tsrx::dom::module+0xda8>
  4b3a07:      	shrq	$0x8, %rdx
  4b3a0b:      	movl	$0x1, %r15d
  4b3a11:      	subq	%rdx, %r15
  4b3a14:      	nopw	%cs:(%rax,%rax)
  4b3a20:      	movq	%r14, %rdi
  4b3a23:      	callq	0x4ceab0 <core::ptr::drop_glue::<vize_l2::lang::tsrx::TsrxRegion> (.llvm.17725997927558240309)>
  4b3a28:      	addq	$0x120, %r14            # imm = 0x120
  4b3a2f:      	incq	%r15
  4b3a32:      	cmpq	$0x1, %r15
  4b3a36:      	jne	0x4b3a20 <vize_l4::lang::tsrx::dom::module+0xd90>
  4b3a38:      	testq	%r13, %r13
  4b3a3b:      	je	0x4b3a46 <vize_l4::lang::tsrx::dom::module+0xdb6>
  4b3a3d:      	movq	%r12, %rdi
  4b3a40:      	callq	*0x48d82(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b3a46:      	movups	0x298(%rsp), %xmm0
  4b3a4e:      	movaps	%xmm0, 0x3f0(%rsp)
  4b3a56:      	movups	0x288(%rsp), %xmm0
  4b3a5e:      	movaps	%xmm0, 0x3e0(%rsp)
  4b3a66:      	movdqu	0x248(%rsp), %xmm0
  4b3a6f:      	movdqu	0x258(%rsp), %xmm1
  4b3a78:      	movups	0x268(%rsp), %xmm2
  4b3a80:      	movups	0x278(%rsp), %xmm3
  4b3a88:      	movaps	%xmm3, 0x3d0(%rsp)
  4b3a90:      	movaps	%xmm2, 0x3c0(%rsp)
  4b3a98:      	movdqa	%xmm1, 0x3b0(%rsp)
  4b3aa1:      	movdqa	%xmm0, 0x3a0(%rsp)
  4b3aaa:      	movq	0x3f0(%rsp), %r15
  4b3ab2:      	movq	0x3f8(%rsp), %rax
  4b3aba:      	movq	%rax, 0x28(%rsp)
  4b3abf:      	cmpq	%rax, %r15
  4b3ac2:      	jne	0x4b3c3b <vize_l4::lang::tsrx::dom::module+0xfab>
  4b3ac8:      	leaq	0x3a0(%rsp), %rdi
  4b3ad0:      	callq	0x48a6d0 <<smallvec::SmallVec<[vize_l4::lang::tsrx::names::Names; 1]> as core::ops::drop::Drop>::drop>
  4b3ad5:      	movq	0x60(%rsp), %rax
  4b3ada:      	leaq	0x18(%rax), %rsi
  4b3ade:      	leaq	0x550(%rsp), %rdi
  4b3ae6:      	callq	0x47eed0 <<vize_l4::lang::tsrx::names::Names>::of_program>
  4b3aeb:      	movq	0x80(%rsp), %r15
  4b3af3:      	movq	0x88(%rsp), %rax
  4b3afb:      	testq	%rax, %rax
  4b3afe:      	movq	%r15, 0xb0(%rsp)
  4b3b06:      	movq	%rax, 0x90(%rsp)
  4b3b0e:      	je	0x4b3c57 <vize_l4::lang::tsrx::dom::module+0xfc7>
  4b3b14:      	imulq	$0x78, %rax, %rbp
  4b3b18:      	addq	%r15, %rbp
  4b3b1b:      	movq	0x560(%rsp), %rbx
  4b3b23:      	leaq	0x550(%rsp), %rdi
  4b3b2b:      	jmp	0x4b3b68 <vize_l4::lang::tsrx::dom::module+0xed8>
  4b3b2d:      	nopl	(%rax)
  4b3b30:      	movq	%rax, %r8
  4b3b33:      	xorl	%eax, %eax
  4b3b35:      	shlq	$0x4, %rax
  4b3b39:      	movdqu	(%r13,%rax), %xmm0
  4b3b40:      	movq	%rbx, %rax
  4b3b43:      	shlq	$0x4, %rax
  4b3b47:      	movdqu	%xmm0, (%r8,%rax)
  4b3b4d:      	movq	%r8, %rax
  4b3b50:      	incq	%rbx
  4b3b53:      	movq	%rbx, 0x560(%rsp)
  4b3b5b:      	addq	$0x78, %r15
  4b3b5f:      	cmpq	%rbp, %r15
  4b3b62:      	je	0x4b3c67 <vize_l4::lang::tsrx::dom::module+0xfd7>
  4b3b68:      	movq	0x50(%r15), %r13
  4b3b6c:      	movq	0x58(%r15), %r12
  4b3b70:      	movq	0x550(%rsp), %rax
  4b3b78:      	subq	%rbx, %rax
  4b3b7b:      	cmpq	%rax, %r12
  4b3b7e:      	ja	0x4b3bfe <vize_l4::lang::tsrx::dom::module+0xf6e>
  4b3b80:      	movq	0x558(%rsp), %rax
  4b3b88:      	testq	%r12, %r12
  4b3b8b:      	je	0x4b3b53 <vize_l4::lang::tsrx::dom::module+0xec3>
  4b3b8d:      	cmpq	$0x1, %r12
  4b3b91:      	je	0x4b3b30 <vize_l4::lang::tsrx::dom::module+0xea0>
  4b3b93:      	movq	%rbx, %rcx
  4b3b96:      	shlq	$0x4, %rcx
  4b3b9a:      	movq	%rax, %r8
  4b3b9d:      	addq	%rax, %rcx
  4b3ba0:      	movq	%r12, %rdx
  4b3ba3:      	andq	$-0x2, %rdx
  4b3ba7:      	negq	%rdx
  4b3baa:      	movl	$0x18, %esi
  4b3baf:      	xorl	%eax, %eax
  4b3bb1:      	nopw	%cs:(%rax,%rax)
  4b3bc0:      	movups	-0x18(%r13,%rsi), %xmm0
  4b3bc6:      	movups	%xmm0, -0x18(%rcx,%rsi)
  4b3bcb:      	movdqu	-0x8(%r13,%rsi), %xmm0
  4b3bd2:      	movdqu	%xmm0, -0x8(%rcx,%rsi)
  4b3bd8:      	addq	$0x20, %rsi
  4b3bdc:      	addq	$-0x2, %rax
  4b3be0:      	cmpq	%rax, %rdx
  4b3be3:      	jne	0x4b3bc0 <vize_l4::lang::tsrx::dom::module+0xf30>
  4b3be5:      	subq	%rax, %rbx
  4b3be8:      	testb	$0x1, %r12b
  4b3bec:      	jne	0x4b3bf6 <vize_l4::lang::tsrx::dom::module+0xf66>
  4b3bee:      	movq	%r8, %rax
  4b3bf1:      	jmp	0x4b3b53 <vize_l4::lang::tsrx::dom::module+0xec3>
  4b3bf6:      	negq	%rax
  4b3bf9:      	jmp	0x4b3b35 <vize_l4::lang::tsrx::dom::module+0xea5>
  4b3bfe:      	movl	$0x8, %ecx
  4b3c03:      	movl	$0x10, %r8d
  4b3c09:      	movq	%rbx, %rsi
  4b3c0c:      	movq	%r12, %rdx
  4b3c0f:      	callq	0x4b1730 <<alloc::raw_vec::RawVecInner<_>>::reserve::do_reserve_and_handle::<alloc::alloc::Global>>
  4b3c14:      	movq	0x558(%rsp), %rax
  4b3c1c:      	movq	0x560(%rsp), %rbx
  4b3c24:      	leaq	0x550(%rsp), %rdi
  4b3c2c:      	cmpq	$0x1, %r12
  4b3c30:      	je	0x4b3b30 <vize_l4::lang::tsrx::dom::module+0xea0>
  4b3c36:      	jmp	0x4b3b93 <vize_l4::lang::tsrx::dom::module+0xf03>
  4b3c3b:      	cmpq	$0x2, 0x3a0(%rsp)
  4b3c44:      	jb	0x4b3ebf <vize_l4::lang::tsrx::dom::module+0x122f>
  4b3c4a:      	movq	0x3a8(%rsp), %rax
  4b3c52:      	jmp	0x4b3ec7 <vize_l4::lang::tsrx::dom::module+0x1237>
  4b3c57:      	movq	0x558(%rsp), %rax
  4b3c5f:      	movq	0x560(%rsp), %rbx
  4b3c67:      	movq	%rax, 0x10(%rsp)
  4b3c6c:      	testq	%rbx, %rbx
  4b3c6f:      	je	0x4b3e50 <vize_l4::lang::tsrx::dom::module+0x11c0>
  4b3c75:      	shlq	$0x4, %rbx
  4b3c79:      	movq	0x10(%rsp), %rdi
  4b3c7e:      	addq	%rdi, %rbx
  4b3c81:      	leaq	-0x42a428(%rip), %rbp   # 0x89860 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x5d0>
  4b3c88:      	leaq	-0x42a1ef(%rip), %r14   # 0x89aa0 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x810>
  4b3c8f:      	jmp	0x4b3cae <vize_l4::lang::tsrx::dom::module+0x101e>
  4b3c91:      	nopw	%cs:(%rax,%rax)
  4b3ca0:      	movq	0x28(%rsp), %rdi
  4b3ca5:      	cmpq	%rbx, %rdi
  4b3ca8:      	je	0x4b3e50 <vize_l4::lang::tsrx::dom::module+0x11c0>
  4b3cae:      	movq	(%rdi), %r15
  4b3cb1:      	movq	0x8(%rdi), %r12
  4b3cb5:      	leaq	-0x4(%r12), %rax
  4b3cba:      	cmpq	$0xc, %rax
  4b3cbe:      	ja	0x4b3d60 <vize_l4::lang::tsrx::dom::module+0x10d0>
  4b3cc4:      	leaq	-0x42aa8b(%rip), %rcx   # 0x89240 <anon.6c8ca2e4bc3c0f0af14bd66e80fed6d1.166.llvm.8812204674500650512+0x2f9>
  4b3ccb:      	movslq	(%rcx,%rax,4), %rax
  4b3ccf:      	addq	%rcx, %rax
  4b3cd2:      	jmpq	*%rax
  4b3cd4:      	cmpl	$0x7874635f, (%r15)     # imm = 0x7874635F
  4b3cdb:      	jne	0x4b3d60 <vize_l4::lang::tsrx::dom::module+0x10d0>
  4b3ce1:      	jmp	0x4b3df7 <vize_l4::lang::tsrx::dom::module+0x1167>
  4b3ce6:      	movl	(%r15), %eax
  4b3ce9:      	movl	$0x72705f5f, %ecx       # imm = 0x72705F5F
  4b3cee:      	xorl	%ecx, %eax
  4b3cf0:      	movl	0x3(%r15), %ecx
  4b3cf4:      	movl	$0x73706f72, %esi       # imm = 0x73706F72
  4b3cf9:      	xorl	%esi, %ecx
  4b3cfb:      	jmp	0x4b3d12 <vize_l4::lang::tsrx::dom::module+0x1082>
  4b3cfd:      	movl	(%r15), %eax
  4b3d00:      	movl	$0x6361635f, %ecx       # imm = 0x6361635F
  4b3d05:      	xorl	%ecx, %eax
  4b3d07:      	movzwl	0x4(%r15), %ecx
  4b3d0c:      	xorl	$0x6568, %ecx           # imm = 0x6568
  4b3d12:      	orl	%eax, %ecx
  4b3d14:      	jne	0x4b3d60 <vize_l4::lang::tsrx::dom::module+0x10d0>
  4b3d16:      	jmp	0x4b3df7 <vize_l4::lang::tsrx::dom::module+0x1167>
  4b3d1b:      	movq	(%r15), %rax
  4b3d1e:      	movabsq	$0x727474416573755f, %rcx # imm = 0x727474416573755F
  4b3d28:      	xorq	%rcx, %rax
  4b3d2b:      	movzbl	0x8(%r15), %ecx
  4b3d30:      	xorq	$0x73, %rcx
  4b3d34:      	orq	%rax, %rcx
  4b3d37:      	jne	0x4b3d60 <vize_l4::lang::tsrx::dom::module+0x10d0>
  4b3d39:      	jmp	0x4b3df7 <vize_l4::lang::tsrx::dom::module+0x1167>
  4b3d3e:      	movdqu	(%r15), %xmm0
  4b3d43:      	pcmpeqb	-0x46f28b(%rip), %xmm0  # 0x44ac0 <anon.9a330cb8206a3cec4353b773824e95af.2156.llvm.17480274659317609317+0x20>
  4b3d4b:      	pmovmskb	%xmm0, %eax
  4b3d4f:      	cmpl	$0xffff, %eax           # imm = 0xFFFF
  4b3d54:      	je	0x4b3df7 <vize_l4::lang::tsrx::dom::module+0x1167>
  4b3d5a:      	nopw	(%rax,%rax)
  4b3d60:      	addq	$0x10, %rdi
  4b3d64:      	movq	%rdi, 0x28(%rsp)
  4b3d69:      	movups	-0x42a9bc(%rip), %xmm0  # 0x893b4 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x124>
  4b3d70:      	leaq	0x3b0(%rsp), %rax
  4b3d78:      	movups	%xmm0, 0x1c(%rax)
  4b3d7c:      	movups	-0x42a9db(%rip), %xmm0  # 0x893a8 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x118>
  4b3d83:      	movups	%xmm0, 0x10(%rax)
  4b3d87:      	movdqu	-0x42a9f7(%rip), %xmm0  # 0x89398 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x108>
  4b3d8f:      	movdqu	%xmm0, (%rax)
  4b3d93:      	movq	0x30(%rsp), %rax
  4b3d98:      	movq	%rax, 0x3e0(%rsp)
  4b3da0:      	xorl	%r13d, %r13d
  4b3da3:      	jmp	0x4b3dbd <vize_l4::lang::tsrx::dom::module+0x112d>
  4b3da5:      	nopw	%cs:(%rax,%rax)
  4b3db0:      	incq	%r13
  4b3db3:      	cmpq	$0x2c, %r13
  4b3db7:      	je	0x4b3ca0 <vize_l4::lang::tsrx::dom::module+0x1010>
  4b3dbd:      	movzbl	0x3b0(%rsp,%r13), %eax
  4b3dc6:      	movq	0x30(%rsp), %rcx
  4b3dcb:      	testq	%rcx, (%rbp,%rax,8)
  4b3dd0:      	je	0x4b3db0 <vize_l4::lang::tsrx::dom::module+0x1120>
  4b3dd2:      	movzbl	(%rax,%r14), %ecx
  4b3dd7:      	cmpq	%rcx, %r12
  4b3dda:      	jne	0x4b3db0 <vize_l4::lang::tsrx::dom::module+0x1120>
  4b3ddc:      	leaq	0x483b5(%rip), %rcx     # 0x4fc198 <anon.314badc08f0abbecfddbbdd4babbae69.187.llvm.17802825556263615916+0x78>
  4b3de3:      	movq	(%rcx,%rax,8), %rdi
  4b3de7:      	movq	%r15, %rsi
  4b3dea:      	movq	%r12, %rdx
  4b3ded:      	callq	*0x48c75(%rip)          # 0x4fca68 <writev+0x4fca68>
  4b3df3:      	testl	%eax, %eax
  4b3df5:      	jne	0x4b3db0 <vize_l4::lang::tsrx::dom::module+0x1120>
  4b3df7:      	leaq	0x3a0(%rsp), %rdi
  4b3dff:      	movl	$0x9, %esi
  4b3e04:      	xorl	%edx, %edx
  4b3e06:      	xorl	%ecx, %ecx
  4b3e08:      	callq	0x4d2200 <<vize_l4::lang::tsrx::Failure>::emit>
  4b3e0d:      	movq	0x3b0(%rsp), %rax
  4b3e15:      	movq	0x50(%rsp), %rcx
  4b3e1a:      	movq	%rax, 0x18(%rcx)
  4b3e1e:      	movdqu	0x3a0(%rsp), %xmm0
  4b3e27:      	movdqu	%xmm0, 0x8(%rcx)
  4b3e2c:      	movq	$0x1, (%rcx)
  4b3e33:      	cmpq	$0x0, 0x550(%rsp)
  4b3e3c:      	je	0x4b3e49 <vize_l4::lang::tsrx::dom::module+0x11b9>
  4b3e3e:      	movq	0x10(%rsp), %rdi
  4b3e43:      	callq	*0x4897f(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b3e49:      	xorl	%ebp, %ebp
  4b3e4b:      	jmp	0x4b43bd <vize_l4::lang::tsrx::dom::module+0x172d>
  4b3e50:      	movq	0x18(%rsp), %rax
  4b3e55:      	leaq	(%rax,%rax), %rdi
  4b3e59:      	cmpq	$0x19, %rdi
  4b3e5d:      	jae	0x4b5845 <vize_l4::lang::tsrx::dom::module+0x2bb5>
  4b3e63:      	movabsq	$-0x4000000000000000, %rdx # imm = 0xC000000000000000
  4b3e6d:      	xorl	%eax, %eax
  4b3e6f:      	movq	0x60(%rsp), %rdi
  4b3e74:      	movq	%rax, 0x140(%rsp)
  4b3e7c:      	movq	$0x0, 0x148(%rsp)
  4b3e88:      	movq	%rdx, 0x150(%rsp)
  4b3e90:      	movl	0x78(%rdi), %eax
  4b3e93:      	testq	%rax, %rax
  4b3e96:      	je	0x4b3f4f <vize_l4::lang::tsrx::dom::module+0x12bf>
  4b3e9c:      	movq	0x70(%rdi), %rcx
  4b3ea0:      	leaq	(%rax,%rax,4), %rax
  4b3ea4:      	shlq	$0x4, %rax
  4b3ea8:      	addq	%rcx, %rax
  4b3eab:      	addq	$-0x4c, %rax
  4b3eaf:      	movl	(%rax), %eax
  4b3eb1:      	testq	%rax, %rax
  4b3eb4:      	jne	0x4b3f61 <vize_l4::lang::tsrx::dom::module+0x12d1>
  4b3eba:      	jmp	0x4b3f8b <vize_l4::lang::tsrx::dom::module+0x12fb>
  4b3ebf:      	leaq	0x3a8(%rsp), %rax
  4b3ec7:      	leaq	(%r15,%r15,8), %rcx
  4b3ecb:      	leaq	(%rax,%rcx,8), %r13
  4b3ecf:      	addq	$0x38, %r13
  4b3ed3:      	negq	0x28(%rsp)
  4b3ed8:      	incq	%r15
  4b3edb:      	jmp	0x4b3efc <vize_l4::lang::tsrx::dom::module+0x126c>
  4b3edd:      	nopl	(%rax)
  4b3ee0:      	addq	$0x48, %r13
  4b3ee4:      	movq	0x28(%rsp), %rax
  4b3ee9:      	addq	%r15, %rax
  4b3eec:      	incq	%rax
  4b3eef:      	incq	%r15
  4b3ef2:      	cmpq	$0x1, %rax
  4b3ef6:      	je	0x4b3ac8 <vize_l4::lang::tsrx::dom::module+0xe38>
  4b3efc:      	movq	%r15, 0x3f0(%rsp)
  4b3f04:      	movq	-0x38(%r13), %rax
  4b3f08:      	movq	-0x20(%r13), %r12
  4b3f0c:      	movq	-0x18(%r13), %r14
  4b3f10:      	movq	-0x8(%r13), %rbp
  4b3f14:      	movq	(%r13), %rbx
  4b3f18:      	testq	%rax, %rax
  4b3f1b:      	je	0x4b3f31 <vize_l4::lang::tsrx::dom::module+0x12a1>
  4b3f1d:      	cmpq	$-0x1, %rax
  4b3f21:      	je	0x4b3ac8 <vize_l4::lang::tsrx::dom::module+0xe38>
  4b3f27:      	movq	-0x30(%r13), %rdi
  4b3f2b:      	callq	*0x48897(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b3f31:      	testq	%r12, %r12
  4b3f34:      	je	0x4b3f3f <vize_l4::lang::tsrx::dom::module+0x12af>
  4b3f36:      	movq	%r14, %rdi
  4b3f39:      	callq	*0x48889(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b3f3f:      	testq	%rbp, %rbp
  4b3f42:      	je	0x4b3ee0 <vize_l4::lang::tsrx::dom::module+0x1250>
  4b3f44:      	movq	%rbx, %rdi
  4b3f47:      	callq	*0x4887b(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b3f4d:      	jmp	0x4b3ee0 <vize_l4::lang::tsrx::dom::module+0x1250>
  4b3f4f:      	cmpq	$0x0, 0x60(%rdi)
  4b3f54:      	je	0x4b3f8b <vize_l4::lang::tsrx::dom::module+0x12fb>
  4b3f56:      	leaq	0x54(%rdi), %rax
  4b3f5a:      	movl	(%rax), %eax
  4b3f5c:      	testq	%rax, %rax
  4b3f5f:      	je	0x4b3f8b <vize_l4::lang::tsrx::dom::module+0x12fb>
  4b3f61:      	movq	0x28(%rdi), %rsi
  4b3f65:      	movq	0x30(%rdi), %rbx
  4b3f69:      	movq	%rbx, %rcx
  4b3f6c:      	subq	%rax, %rcx
  4b3f6f:      	movq	%rax, 0x28(%rsp)
  4b3f74:      	jbe	0x4b400e <vize_l4::lang::tsrx::dom::module+0x137e>
  4b3f7a:      	cmpb	$-0x40, (%rsi,%rax)
  4b3f7e:      	jge	0x4b4014 <vize_l4::lang::tsrx::dom::module+0x1384>
  4b3f84:      	xorl	%esi, %esi
  4b3f86:      	jmp	0x4b4017 <vize_l4::lang::tsrx::dom::module+0x1387>
  4b3f8b:      	xorl	%ebx, %ebx
  4b3f8d:      	jmp	0x4b46c2 <vize_l4::lang::tsrx::dom::module+0x1a32>
  4b3f92:      	leaq	(%r15,%rbp), %rax
  4b3f96:      	addq	$0x78, %rax
  4b3f9a:      	movq	%rax, 0xd0(%rsp)
  4b3fa2:      	movq	0x10(%rsp), %rbx
  4b3fa7:      	movq	0x20(%rsp), %rax
  4b3fac:      	leaq	0x120(%rbx,%rax), %rax
  4b3fb4:      	movq	%rax, 0xe8(%rsp)
  4b3fbc:      	leaq	0x3a0(%rsp), %rdi
  4b3fc4:      	movl	$0x2, %esi
  4b3fc9:      	callq	0x4d2200 <<vize_l4::lang::tsrx::Failure>::emit>
  4b3fce:      	movq	0x3b0(%rsp), %rax
  4b3fd6:      	movq	0x50(%rsp), %rcx
  4b3fdb:      	movq	%rax, 0x18(%rcx)
  4b3fdf:      	movups	0x3a0(%rsp), %xmm0
  4b3fe7:      	movups	%xmm0, 0x8(%rcx)
  4b3feb:      	movq	$0x1, (%rcx)
  4b3ff2:      	movq	0x48(%rsp), %r12
  4b3ff7:      	movq	0x58(%rsp), %r15
  4b3ffc:      	leaq	0x6b0(%rsp), %rdi
  4b4004:      	callq	0x4ab580 <core::ptr::drop_glue::<vize_l2::artifact::L2TemplateParts>>
  4b4009:      	jmp	0x4b434b <vize_l4::lang::tsrx::dom::module+0x16bb>
  4b400e:      	jne	0x4b3f84 <vize_l4::lang::tsrx::dom::module+0x12f4>
  4b4014:      	addq	%rax, %rsi
  4b4017:      	testq	%rsi, %rsi
  4b401a:      	movl	$0x1, %edx
  4b401f:      	cmovneq	%rsi, %rdx
  4b4023:      	cmoveq	%rsi, %rcx
  4b4027:      	xorl	%r10d, %r10d
  4b402a:      	movabsq	$-0x7f7f7f7f7f7f7f80, %rdi # imm = 0x8080808080808080
  4b4034:      	movabsq	$0xa0a0a0a0a0a0a0a, %r8 # imm = 0xA0A0A0A0A0A0A0A
  4b403e:      	movabsq	$0x101010101010100, %rax # imm = 0x101010101010100
  4b4048:      	movq	%rcx, %r11
  4b404b:      	subq	%r10, %r11
  4b404e:      	leaq	(%rdx,%r10), %r14
  4b4052:      	cmpq	$0xf, %r11
  4b4056:      	ja	0x4b4088 <vize_l4::lang::tsrx::dom::module+0x13f8>
  4b4058:      	cmpq	%r10, %rcx
  4b405b:      	je	0x4b469d <vize_l4::lang::tsrx::dom::module+0x1a0d>
  4b4061:      	xorl	%r15d, %r15d
  4b4064:      	nopw	%cs:(%rax,%rax)
  4b4070:      	cmpb	$0xa, (%r14,%r15)
  4b4075:      	je	0x4b4134 <vize_l4::lang::tsrx::dom::module+0x14a4>
  4b407b:      	incq	%r15
  4b407e:      	cmpq	%r15, %r11
  4b4081:      	jne	0x4b4070 <vize_l4::lang::tsrx::dom::module+0x13e0>
  4b4083:      	jmp	0x4b469d <vize_l4::lang::tsrx::dom::module+0x1a0d>
  4b4088:      	leaq	0x7(%r14), %r12
  4b408c:      	andq	$-0x8, %r12
  4b4090:      	subq	%r14, %r12
  4b4093:      	jne	0x4b40eb <vize_l4::lang::tsrx::dom::module+0x145b>
  4b4095:      	leaq	-0x10(%r11), %r15
  4b4099:      	xorl	%r12d, %r12d
  4b409c:      	leaq	0x8(%rdx), %rsi
  4b40a0:      	leaq	(%rsi,%r10), %r13
  4b40a4:      	nopw	%cs:(%rax,%rax)
  4b40b0:      	movq	-0x8(%r13,%r12), %rsi
  4b40b5:      	movq	%rsi, %rbp
  4b40b8:      	xorq	%r8, %rbp
  4b40bb:      	movq	%rax, %r9
  4b40be:      	subq	%rbp, %r9
  4b40c1:      	orq	%rsi, %r9
  4b40c4:      	movq	(%r13,%r12), %rsi
  4b40c9:      	xorq	%r8, %rsi
  4b40cc:      	movq	%rax, %rbp
  4b40cf:      	subq	%rsi, %rbp
  4b40d2:      	orq	%rsi, %rbp
  4b40d5:      	andq	%rdi, %r9
  4b40d8:      	andq	%rbp, %r9
  4b40db:      	cmpq	%rdi, %r9
  4b40de:      	jne	0x4b4108 <vize_l4::lang::tsrx::dom::module+0x1478>
  4b40e0:      	addq	$0x10, %r12
  4b40e4:      	cmpq	%r15, %r12
  4b40e7:      	jbe	0x4b40b0 <vize_l4::lang::tsrx::dom::module+0x1420>
  4b40e9:      	jmp	0x4b4108 <vize_l4::lang::tsrx::dom::module+0x1478>
  4b40eb:      	xorl	%r15d, %r15d
  4b40ee:      	nop
  4b40f0:      	cmpb	$0xa, (%r14,%r15)
  4b40f5:      	je	0x4b4134 <vize_l4::lang::tsrx::dom::module+0x14a4>
  4b40f7:      	incq	%r15
  4b40fa:      	cmpq	%r15, %r12
  4b40fd:      	jne	0x4b40f0 <vize_l4::lang::tsrx::dom::module+0x1460>
  4b40ff:      	leaq	-0x10(%r11), %r15
  4b4103:      	cmpq	%r15, %r12
  4b4106:      	jbe	0x4b409c <vize_l4::lang::tsrx::dom::module+0x140c>
  4b4108:      	movq	%r12, %r15
  4b410b:      	cmpq	%r12, %r11
  4b410e:      	je	0x4b469d <vize_l4::lang::tsrx::dom::module+0x1a0d>
  4b4114:      	nopw	%cs:(%rax,%rax)
  4b4120:      	cmpb	$0xa, (%r14,%r15)
  4b4125:      	je	0x4b4134 <vize_l4::lang::tsrx::dom::module+0x14a4>
  4b4127:      	incq	%r15
  4b412a:      	cmpq	%r15, %r11
  4b412d:      	jne	0x4b4120 <vize_l4::lang::tsrx::dom::module+0x1490>
  4b412f:      	jmp	0x4b469d <vize_l4::lang::tsrx::dom::module+0x1a0d>
  4b4134:      	leaq	(%r15,%r10), %r11
  4b4138:      	incq	%r11
  4b413b:      	addq	%r10, %r15
  4b413e:      	cmpq	%rcx, %r15
  4b4141:      	jae	0x4b4163 <vize_l4::lang::tsrx::dom::module+0x14d3>
  4b4143:      	movzbl	(%rdx,%r15), %ebp
  4b4148:      	cmpq	%rcx, %r11
  4b414b:      	ja	0x4b468c <vize_l4::lang::tsrx::dom::module+0x19fc>
  4b4151:      	movq	%r11, %r10
  4b4154:      	cmpb	$0xa, %bpl
  4b4158:      	jne	0x4b4048 <vize_l4::lang::tsrx::dom::module+0x13b8>
  4b415e:      	jmp	0x4b468c <vize_l4::lang::tsrx::dom::module+0x19fc>
  4b4163:      	movq	%r11, %r10
  4b4166:      	cmpq	%rcx, %r11
  4b4169:      	jbe	0x4b4048 <vize_l4::lang::tsrx::dom::module+0x13b8>
  4b416f:      	jmp	0x4b469d <vize_l4::lang::tsrx::dom::module+0x1a0d>
  4b4174:      	movq	0x40(%rsp), %rcx
  4b4179:      	addq	%rbp, %rcx
  4b417c:      	addq	$0x78, %rcx
  4b4180:      	leaq	(%r12,%rax), %r14
  4b4184:      	addq	$0x120, %r14            # imm = 0x120
  4b418b:      	movq	0x48(%rsp), %r13
  4b4190:      	movq	0x130(%rsp), %rsi
  4b4198:      	jmp	0x4b39df <vize_l4::lang::tsrx::dom::module+0xd4f>
  4b419d:      	leaq	(%r15,%rbp), %rax
  4b41a1:      	addq	$0x78, %rax
  4b41a5:      	movq	%rax, 0xd0(%rsp)
  4b41ad:      	movq	0x10(%rsp), %rax
  4b41b2:      	movq	0x20(%rsp), %rcx
  4b41b7:      	leaq	0x120(%rax,%rcx), %rax
  4b41bf:      	movq	%rax, 0xe8(%rsp)
  4b41c7:      	movq	0x48(%r15,%rbp), %rax
  4b41cc:      	movl	0x10(%rax), %edx
  4b41cf:      	movl	0x14(%rax), %ecx
  4b41d2:      	leaq	0x648(%rsp), %rdi
  4b41da:      	movl	$0xa, %esi
  4b41df:      	callq	0x4d2200 <<vize_l4::lang::tsrx::Failure>::emit>
  4b41e4:      	movq	0x658(%rsp), %rax
  4b41ec:      	movdqu	0x648(%rsp), %xmm0
  4b41f5:      	movdqa	%xmm0, 0x4f0(%rsp)
  4b41fe:      	movq	%rax, 0x500(%rsp)
  4b4206:      	movq	0x50(%rsp), %rcx
  4b420b:      	movq	%rax, 0x18(%rcx)
  4b420f:      	movdqu	%xmm0, 0x8(%rcx)
  4b4214:      	movq	$0x1, (%rcx)
  4b421b:      	movq	0x10(%rsp), %rbx
  4b4220:      	movq	0x48(%rsp), %r12
  4b4225:      	movq	0x58(%rsp), %r15
  4b422a:      	jmp	0x4b42c0 <vize_l4::lang::tsrx::dom::module+0x1630>
  4b422f:      	leaq	(%r15,%rbp), %rax
  4b4233:      	addq	$0x78, %rax
  4b4237:      	movq	%rax, 0xd0(%rsp)
  4b423f:      	movq	0x10(%rsp), %rax
  4b4244:      	movq	0x20(%rsp), %rcx
  4b4249:      	leaq	0x120(%rax,%rcx), %rax
  4b4251:      	movq	%rax, 0xe8(%rsp)
  4b4259:      	movq	0x48(%r15,%rbp), %rax
  4b425e:      	movl	0x10(%rax), %edx
  4b4261:      	movl	0x14(%rax), %ecx
  4b4264:      	leaq	0x140(%rsp), %rdi
  4b426c:      	movl	$0xa, %esi
  4b4271:      	callq	0x4d2200 <<vize_l4::lang::tsrx::Failure>::emit>
  4b4276:      	movq	0x150(%rsp), %rax
  4b427e:      	movq	0x50(%rsp), %rcx
  4b4283:      	movq	%rax, 0x18(%rcx)
  4b4287:      	movups	0x140(%rsp), %xmm0
  4b428f:      	movups	%xmm0, 0x8(%rcx)
  4b4293:      	movq	$0x1, (%rcx)
  4b429a:      	cmpb	$-0x28, 0xc0(%rsp)
  4b42a2:      	movq	0x48(%rsp), %r12
  4b42a7:      	movq	0x58(%rsp), %r15
  4b42ac:      	je	0x4b5863 <vize_l4::lang::tsrx::dom::module+0x2bd3>
  4b42b2:      	cmpb	$-0x28, %bl
  4b42b5:      	movq	0x10(%rsp), %rbx
  4b42ba:      	je	0x4b587f <vize_l4::lang::tsrx::dom::module+0x2bef>
  4b42c0:      	leaq	0x550(%rsp), %rdi
  4b42c8:      	callq	0x4ab9f0 <core::ptr::drop_glue::<vize_l2::analysis::pass_facts::L2Analyses>>
  4b42cd:      	leaq	0x3a0(%rsp), %rdi
  4b42d5:      	callq	0x4ab890 <core::ptr::drop_glue::<vize_l1_to_l2::lower::Lowered>>
  4b42da:      	leaq	0x660(%rsp), %rdi
  4b42e2:      	callq	0x4abce0 <core::ptr::drop_glue::<vize_l4::targets::dom::artifact::options::BindingTable>>
  4b42e7:      	cmpq	$0x0, 0x308(%rsp)
  4b42f0:      	je	0x4b4300 <vize_l4::lang::tsrx::dom::module+0x1670>
  4b42f2:      	movq	0xb0(%rsp), %rdi
  4b42fa:      	callq	*0x484c8(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b4300:      	cmpq	$0x0, 0x1e8(%rsp)
  4b4309:      	je	0x4b4319 <vize_l4::lang::tsrx::dom::module+0x1689>
  4b430b:      	movq	0x1f0(%rsp), %rdi
  4b4313:      	callq	*0x484af(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b4319:      	cmpq	$0x0, 0x200(%rsp)
  4b4322:      	je	0x4b4332 <vize_l4::lang::tsrx::dom::module+0x16a2>
  4b4324:      	movq	0x208(%rsp), %rdi
  4b432c:      	callq	*0x48496(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b4332:      	cmpq	$0x0, 0x218(%rsp)
  4b433b:      	je	0x4b434b <vize_l4::lang::tsrx::dom::module+0x16bb>
  4b433d:      	movq	0x220(%rsp), %rdi
  4b4345:      	callq	*0x4847d(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b434b:      	leaq	-0x120(%r15), %rax
  4b4352:      	movq	0x20(%rsp), %rcx
  4b4357:      	cmpq	%rcx, %rax
  4b435a:      	je	0x4b43ac <vize_l4::lang::tsrx::dom::module+0x171c>
  4b435c:      	subq	%rcx, %r15
  4b435f:      	addq	$-0x120, %r15           # imm = 0xFEE0
  4b4366:      	leaq	(%rbx,%rcx), %r14
  4b436a:      	addq	$0x240, %r14            # imm = 0x240
  4b4371:      	movabsq	$-0x1c71c71c71c71c71, %rcx # imm = 0xE38E38E38E38E38F
  4b437b:      	movq	%r15, %rax
  4b437e:      	mulq	%rcx
  4b4381:      	shrq	$0x8, %rdx
  4b4385:      	movl	$0x1, %r15d
  4b438b:      	subq	%rdx, %r15
  4b438e:      	nop
  4b4390:      	leaq	-0x120(%r14), %rdi
  4b4397:      	callq	0x4ceab0 <core::ptr::drop_glue::<vize_l2::lang::tsrx::TsrxRegion> (.llvm.17725997927558240309)>
  4b439c:      	incq	%r15
  4b439f:      	addq	$0x120, %r14            # imm = 0x120
  4b43a6:      	cmpq	$0x1, %r15
  4b43aa:      	jne	0x4b4390 <vize_l4::lang::tsrx::dom::module+0x1700>
  4b43ac:      	testq	%r12, %r12
  4b43af:      	je	0x4b43ba <vize_l4::lang::tsrx::dom::module+0x172a>
  4b43b1:      	movq	%rbx, %rdi
  4b43b4:      	callq	*0x4840e(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b43ba:      	movb	$0x1, %bpl
  4b43bd:      	leaq	0x78(%rsp), %rdi
  4b43c2:      	callq	0x42d360 <<alloc::vec::Vec<(vize_l4::lang::tsrx::names::Names, alloc::vec::Vec<&str>, compact_str::CompactString)> as core::ops::drop::Drop>::drop>
  4b43c7:      	cmpq	$0x0, 0x78(%rsp)
  4b43cd:      	je	0x4b43dd <vize_l4::lang::tsrx::dom::module+0x174d>
  4b43cf:      	movq	0x80(%rsp), %rdi
  4b43d7:      	callq	*0x483eb(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b43dd:      	testb	%bpl, %bpl
  4b43e0:      	je	0x4b440d <vize_l4::lang::tsrx::dom::module+0x177d>
  4b43e2:      	movq	0x298(%rsp), %r15
  4b43ea:      	movq	0x2a0(%rsp), %rax
  4b43f2:      	movq	%rax, 0x18(%rsp)
  4b43f7:      	cmpq	%rax, %r15
  4b43fa:      	jne	0x4b448e <vize_l4::lang::tsrx::dom::module+0x17fe>
  4b4400:      	leaq	0x248(%rsp), %rdi
  4b4408:      	callq	0x48a6d0 <<smallvec::SmallVec<[vize_l4::lang::tsrx::names::Names; 1]> as core::ops::drop::Drop>::drop>
  4b440d:      	movq	0x118(%rsp), %rbx
  4b4415:      	movq	0x120(%rsp), %r14
  4b441d:      	testq	%r14, %r14
  4b4420:      	je	0x4b581a <vize_l4::lang::tsrx::dom::module+0x2b8a>
  4b4426:      	decq	0xc8(%rsp)
  4b442e:      	movl	$0x1, %r15d
  4b4434:      	movq	0x4838d(%rip), %r12     # 0x4fc7c8 <writev+0x4fc7c8>
  4b443b:      	movq	%rbx, %r13
  4b443e:      	jmp	0x4b4461 <vize_l4::lang::tsrx::dom::module+0x17d1>
  4b4440:      	movl	$0x10, %ecx
  4b4445:      	cmpq	$0x0, 0x8(%r13)
  4b444a:      	je	0x4b4454 <vize_l4::lang::tsrx::dom::module+0x17c4>
  4b444c:      	movq	(%r13,%rcx), %rdi
  4b4451:      	callq	*%r12
  4b4454:      	addq	$0x78, %r13
  4b4458:      	decq	%r14
  4b445b:      	je	0x4b581a <vize_l4::lang::tsrx::dom::module+0x2b8a>
  4b4461:      	movq	(%r13), %rax
  4b4465:      	movq	%rax, %rcx
  4b4468:      	xorq	0xc8(%rsp), %rcx
  4b4470:      	testq	%rax, %rax
  4b4473:      	cmovnsq	%r15, %rcx
  4b4477:      	testq	%rcx, %rcx
  4b447a:      	je	0x4b4454 <vize_l4::lang::tsrx::dom::module+0x17c4>
  4b447c:      	cmpq	$0x1, %rcx
  4b4480:      	jne	0x4b4440 <vize_l4::lang::tsrx::dom::module+0x17b0>
  4b4482:      	movl	$0x8, %ecx
  4b4487:      	testq	%rax, %rax
  4b448a:      	jne	0x4b444c <vize_l4::lang::tsrx::dom::module+0x17bc>
  4b448c:      	jmp	0x4b4454 <vize_l4::lang::tsrx::dom::module+0x17c4>
  4b448e:      	cmpq	$0x2, 0x248(%rsp)
  4b4497:      	jb	0x4b44a9 <vize_l4::lang::tsrx::dom::module+0x1819>
  4b4499:      	movq	0x250(%rsp), %rax
  4b44a1:      	movq	%rax, 0x138(%rsp)
  4b44a9:      	leaq	(%r15,%r15,8), %rax
  4b44ad:      	movq	0x138(%rsp), %rcx
  4b44b5:      	leaq	(%rcx,%rax,8), %r13
  4b44b9:      	addq	$0x38, %r13
  4b44bd:      	negq	0x18(%rsp)
  4b44c2:      	incq	%r15
  4b44c5:      	jmp	0x4b44ec <vize_l4::lang::tsrx::dom::module+0x185c>
  4b44c7:      	nopw	(%rax,%rax)
  4b44d0:      	addq	$0x48, %r13
  4b44d4:      	movq	0x18(%rsp), %rax
  4b44d9:      	addq	%r15, %rax
  4b44dc:      	incq	%rax
  4b44df:      	incq	%r15
  4b44e2:      	cmpq	$0x1, %rax
  4b44e6:      	je	0x4b4400 <vize_l4::lang::tsrx::dom::module+0x1770>
  4b44ec:      	movq	%r15, 0x298(%rsp)
  4b44f4:      	movq	-0x38(%r13), %rax
  4b44f8:      	movq	-0x20(%r13), %r12
  4b44fc:      	movq	-0x18(%r13), %r14
  4b4500:      	movq	-0x8(%r13), %rbp
  4b4504:      	movq	(%r13), %rbx
  4b4508:      	testq	%rax, %rax
  4b450b:      	je	0x4b4521 <vize_l4::lang::tsrx::dom::module+0x1891>
  4b450d:      	cmpq	$-0x1, %rax
  4b4511:      	je	0x4b4400 <vize_l4::lang::tsrx::dom::module+0x1770>
  4b4517:      	movq	-0x30(%r13), %rdi
  4b451b:      	callq	*0x482a7(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b4521:      	testq	%r12, %r12
  4b4524:      	je	0x4b452f <vize_l4::lang::tsrx::dom::module+0x189f>
  4b4526:      	movq	%r14, %rdi
  4b4529:      	callq	*0x48299(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b452f:      	testq	%rbp, %rbp
  4b4532:      	je	0x4b44d0 <vize_l4::lang::tsrx::dom::module+0x1840>
  4b4534:      	movq	%rbx, %rdi
  4b4537:      	callq	*0x4828b(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b453d:      	jmp	0x4b44d0 <vize_l4::lang::tsrx::dom::module+0x1840>
  4b453f:      	movq	0x10(%rsp), %r12
  4b4544:      	movq	0x48(%rsp), %r13
  4b4549:      	movq	0x130(%rsp), %rsi
  4b4551:      	movq	0x398(%rsp), %rcx
  4b4559:      	jmp	0x4b39df <vize_l4::lang::tsrx::dom::module+0xd4f>
  4b455e:      	movq	0x40(%rsp), %rax
  4b4563:      	leaq	(%rax,%rbp), %rcx
  4b4567:      	addq	$0x78, %rcx
  4b456b:      	movq	0x130(%rsp), %rsi
  4b4573:      	movq	%rsi, %r14
  4b4576:      	movq	0x10(%rsp), %r12
  4b457b:      	movq	0x48(%rsp), %r13
  4b4580:      	jmp	0x4b39df <vize_l4::lang::tsrx::dom::module+0xd4f>
  4b4585:      	leaq	(%r15,%rbp), %rcx
  4b4589:      	addq	$0x78, %rcx
  4b458d:      	movq	%rcx, 0xd0(%rsp)
  4b4595:      	movq	0x10(%rsp), %rbx
  4b459a:      	movq	0x20(%rsp), %rcx
  4b459f:      	leaq	0x120(%rbx,%rcx), %rcx
  4b45a7:      	movq	%rcx, 0xe8(%rsp)
  4b45af:      	movl	0x10(%rax), %edx
  4b45b2:      	movl	0x14(%rax), %ecx
  4b45b5:      	leaq	0x3a0(%rsp), %rdi
  4b45bd:      	movl	$0x7, %esi
  4b45c2:      	callq	0x4d2200 <<vize_l4::lang::tsrx::Failure>::emit>
  4b45c7:      	movq	0x3b0(%rsp), %rax
  4b45cf:      	movq	0x50(%rsp), %rcx
  4b45d4:      	movq	%rax, 0x18(%rcx)
  4b45d8:      	movdqu	0x3a0(%rsp), %xmm0
  4b45e1:      	movdqu	%xmm0, 0x8(%rcx)
  4b45e6:      	movq	$0x1, (%rcx)
  4b45ed:      	cmpq	$0x0, 0x1e8(%rsp)
  4b45f6:      	movq	0x48(%rsp), %r12
  4b45fb:      	movq	0x58(%rsp), %r15
  4b4600:      	je	0x4b4610 <vize_l4::lang::tsrx::dom::module+0x1980>
  4b4602:      	movq	0x1f0(%rsp), %rdi
  4b460a:      	callq	*0x481b8(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b4610:      	cmpq	$0x0, 0x200(%rsp)
  4b4619:      	je	0x4b4629 <vize_l4::lang::tsrx::dom::module+0x1999>
  4b461b:      	movq	0x208(%rsp), %rdi
  4b4623:      	callq	*0x4819f(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b4629:      	cmpq	$0x0, 0x218(%rsp)
  4b4632:      	je	0x4b3ffc <vize_l4::lang::tsrx::dom::module+0x136c>
  4b4638:      	movq	0x220(%rsp), %rdi
  4b4640:      	callq	*0x48182(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b4646:      	jmp	0x4b3ffc <vize_l4::lang::tsrx::dom::module+0x136c>
  4b464b:      	leaq	(%r15,%rbp), %rax
  4b464f:      	addq	$0x78, %rax
  4b4653:      	movq	%rax, 0xd0(%rsp)
  4b465b:      	movq	0x10(%rsp), %rbx
  4b4660:      	movq	0x20(%rsp), %rax
  4b4665:      	leaq	0x120(%rbx,%rax), %rax
  4b466d:      	movq	%rax, 0xe8(%rsp)
  4b4675:      	leaq	0x3a0(%rsp), %rdi
  4b467d:      	movl	$0xa, %esi
  4b4682:      	callq	0x4d2200 <<vize_l4::lang::tsrx::Failure>::emit>
  4b4687:      	jmp	0x4b3fce <vize_l4::lang::tsrx::dom::module+0x133e>
  4b468c:      	cmpb	$0xa, %bpl
  4b4690:      	jne	0x4b469d <vize_l4::lang::tsrx::dom::module+0x1a0d>
  4b4692:      	movq	0x28(%rsp), %rax
  4b4697:      	leal	(%rax,%r15), %ebx
  4b469b:      	incl	%ebx
  4b469d:      	movq	0x60(%rsp), %rax
  4b46a2:      	cmpl	$0x0, 0x90(%rax)
  4b46a9:      	je	0x4b46c2 <vize_l4::lang::tsrx::dom::module+0x1a32>
  4b46ab:      	movq	0x88(%rax), %rax
  4b46b2:      	movq	0x8(%rax), %rax
  4b46b6:      	cmpl	(%rax), %ebx
  4b46b8:      	movq	0x28(%rsp), %rax
  4b46bd:      	cmovbel	%ebx, %eax
  4b46c0:      	movl	%eax, %ebx
  4b46c2:      	movl	%ebx, %r15d
  4b46c5:      	movq	0x18(%rsp), %rax
  4b46ca:      	cmpq	%r15, %rax
  4b46cd:      	jae	0x4b46d8 <vize_l4::lang::tsrx::dom::module+0x1a48>
  4b46cf:      	movl	$0x1, %esi
  4b46d4:      	xorl	%edx, %edx
  4b46d6:      	jmp	0x4b470d <vize_l4::lang::tsrx::dom::module+0x1a7d>
  4b46d8:      	movq	%r15, %rdx
  4b46db:      	movq	0x8(%rsp), %rsi
  4b46e0:      	testq	%rax, %rax
  4b46e3:      	je	0x4b470d <vize_l4::lang::tsrx::dom::module+0x1a7d>
  4b46e5:      	movq	%r15, %rdx
  4b46e8:      	movq	0x8(%rsp), %rsi
  4b46ed:      	cmpq	%r15, 0x18(%rsp)
  4b46f2:      	je	0x4b470d <vize_l4::lang::tsrx::dom::module+0x1a7d>
  4b46f4:      	xorl	%edx, %edx
  4b46f6:      	movq	0x8(%rsp), %rax
  4b46fb:      	cmpb	$-0x40, (%rax,%r15)
  4b4700:      	cmovgeq	%r15, %rdx
  4b4704:      	movl	$0x1, %esi
  4b4709:      	cmovgeq	%rax, %rsi
  4b470d:      	leaq	0x140(%rsp), %r14
  4b4715:      	movq	%r14, %rdi
  4b4718:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b471d:      	testl	%ebx, %ebx
  4b471f:      	je	0x4b477c <vize_l4::lang::tsrx::dom::module+0x1aec>
  4b4721:      	movzbl	0x157(%rsp), %eax
  4b4729:      	leal	0x40(%rax), %ecx
  4b472c:      	movzbl	%cl, %edx
  4b472f:      	cmpb	$0x18, %dl
  4b4732:      	movl	$0x18, %ecx
  4b4737:      	cmovbl	%edx, %ecx
  4b473a:      	cmpb	$-0x28, %al
  4b473c:      	jb	0x4b474d <vize_l4::lang::tsrx::dom::module+0x1abd>
  4b473e:      	movq	0x148(%rsp), %rcx
  4b4746:      	testq	%rcx, %rcx
  4b4749:      	jne	0x4b4755 <vize_l4::lang::tsrx::dom::module+0x1ac5>
  4b474b:      	jmp	0x4b4769 <vize_l4::lang::tsrx::dom::module+0x1ad9>
  4b474d:      	movzbl	%cl, %ecx
  4b4750:      	testq	%rcx, %rcx
  4b4753:      	je	0x4b4769 <vize_l4::lang::tsrx::dom::module+0x1ad9>
  4b4755:      	cmpb	$-0x28, %al
  4b4757:      	jb	0x4b4761 <vize_l4::lang::tsrx::dom::module+0x1ad1>
  4b4759:      	movq	0x140(%rsp), %r14
  4b4761:      	cmpb	$0xa, -0x1(%r14,%rcx)
  4b4767:      	je	0x4b477c <vize_l4::lang::tsrx::dom::module+0x1aec>
  4b4769:      	leaq	0x140(%rsp), %rdi
  4b4771:      	movl	$0xa, %esi
  4b4776:      	callq	*0x481ac(%rip)          # 0x4fc928 <writev+0x4fc928>
  4b477c:      	leaq	-0x42afa4(%rip), %rsi   # 0x897df <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x54f>
  4b4783:      	leaq	0x140(%rsp), %rdi
  4b478b:      	movl	$0x2c, %edx
  4b4790:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4795:      	movq	0x118(%rsp), %rax
  4b479d:      	movq	%rax, 0x10(%rsp)
  4b47a2:      	movq	0x120(%rsp), %r14
  4b47aa:      	testq	%r14, %r14
  4b47ad:      	je	0x4b47ef <vize_l4::lang::tsrx::dom::module+0x1b5f>
  4b47af:      	imulq	$0x78, %r14, %rax
  4b47b3:      	movq	0x10(%rsp), %rcx
  4b47b8:      	addq	%rcx, %rax
  4b47bb:      	jmp	0x4b47c9 <vize_l4::lang::tsrx::dom::module+0x1b39>
  4b47bd:      	nopl	(%rax)
  4b47c0:      	addq	$0x78, %rcx
  4b47c4:      	cmpq	%rax, %rcx
  4b47c7:      	je	0x4b47ef <vize_l4::lang::tsrx::dom::module+0x1b5f>
  4b47c9:      	cmpq	$0x0, (%rcx)
  4b47cd:      	js	0x4b47c0 <vize_l4::lang::tsrx::dom::module+0x1b30>
  4b47cf:      	cmpq	$0x0, 0x20(%rcx)
  4b47d4:      	je	0x4b47c0 <vize_l4::lang::tsrx::dom::module+0x1b30>
  4b47d6:      	leaq	-0x42afd2(%rip), %rsi   # 0x8980b <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x57b>
  4b47dd:      	leaq	0x140(%rsp), %rdi
  4b47e5:      	movl	$0x17, %edx
  4b47ea:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b47ef:      	movq	%r14, 0x20(%rsp)
  4b47f4:      	movq	%r15, 0x28(%rsp)
  4b47f9:      	movq	$0x2c, 0x3a8(%rsp)
  4b4805:      	movups	-0x42b474(%rip), %xmm0  # 0x89398 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x108>
  4b480c:      	movups	%xmm0, 0x3b0(%rsp)
  4b4814:      	movups	-0x42b473(%rip), %xmm0  # 0x893a8 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x118>
  4b481b:      	movups	%xmm0, 0x3c0(%rsp)
  4b4823:      	movdqu	-0x42b477(%rip), %xmm0  # 0x893b4 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x124>
  4b482b:      	movdqu	%xmm0, 0x3cc(%rsp)
  4b4834:      	xorl	%r13d, %r13d
  4b4837:      	leaq	-0x42afde(%rip), %r12   # 0x89860 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x5d0>
  4b483e:      	leaq	0x140(%rsp), %r15
  4b4846:      	nopw	%cs:(%rax,%rax)
  4b4850:      	cmpq	$0x2c, %r13
  4b4854:      	je	0x4b4904 <vize_l4::lang::tsrx::dom::module+0x1c74>
  4b485a:      	movzbl	0x3b0(%rsp,%r13), %eax
  4b4863:      	movq	0x30(%rsp), %rcx
  4b4868:      	testq	%rcx, (%r12,%rax,8)
  4b486c:      	jne	0x4b4873 <vize_l4::lang::tsrx::dom::module+0x1be3>
  4b486e:      	incq	%r13
  4b4871:      	jmp	0x4b4850 <vize_l4::lang::tsrx::dom::module+0x1bc0>
  4b4873:      	leaq	-0x42aeba(%rip), %rcx   # 0x899c0 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x730>
  4b487a:      	movslq	(%rcx,%rax,4), %rbp
  4b487e:      	leaq	-0x42ae15(%rip), %rcx   # 0x89a70 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x7e0>
  4b4885:      	movzbl	(%rax,%rcx), %r14d
  4b488a:      	leaq	-0x42adf1(%rip), %rcx   # 0x89aa0 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x810>
  4b4891:      	movzbl	(%rax,%rcx), %ecx
  4b4895:      	movq	%rcx, 0x70(%rsp)
  4b489a:      	leaq	0x478f7(%rip), %rcx     # 0x4fc198 <anon.314badc08f0abbecfddbbdd4babbae69.187.llvm.17802825556263615916+0x78>
  4b48a1:      	movq	(%rcx,%rax,8), %rax
  4b48a5:      	movq	%rax, 0x68(%rsp)
  4b48aa:      	movl	$0x2, %edx
  4b48af:      	movq	%r15, %rdi
  4b48b2:      	leaq	-0x42b52d(%rip), %rsi   # 0x8938c <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0xfc>
  4b48b9:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b48be:      	leaq	-0x42af05(%rip), %rax   # 0x899c0 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x730>
  4b48c5:      	addq	%rax, %rbp
  4b48c8:      	movq	%r15, %rdi
  4b48cb:      	movq	%rbp, %rsi
  4b48ce:      	movq	%r14, %rdx
  4b48d1:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b48d6:      	movl	$0x4, %edx
  4b48db:      	movq	%r15, %rdi
  4b48de:      	leaq	-0x467555(%rip), %rsi   # 0x4d390 <anon.08a520ffb643c7a88561fa570fb71458.85.llvm.14027753047717872841+0x18>
  4b48e5:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b48ea:      	incq	%r13
  4b48ed:      	movq	%r15, %rdi
  4b48f0:      	movq	0x68(%rsp), %rsi
  4b48f5:      	movq	0x70(%rsp), %rdx
  4b48fa:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b48ff:      	jmp	0x4b4850 <vize_l4::lang::tsrx::dom::module+0x1bc0>
  4b4904:      	leaq	-0x42b0e9(%rip), %rsi   # 0x89822 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x592>
  4b490b:      	leaq	0x140(%rsp), %rdi
  4b4913:      	movl	$0xf, %edx
  4b4918:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b491d:      	movq	0x28(%rsp), %rdi
  4b4922:      	movq	0x20(%rsp), %rcx
  4b4927:      	movq	0x90(%rsp), %rax
  4b492f:      	cmpq	%rax, %rcx
  4b4932:      	cmovbq	%rcx, %rax
  4b4936:      	movq	%rax, 0x90(%rsp)
  4b493e:      	testq	%rax, %rax
  4b4941:      	je	0x4b56c6 <vize_l4::lang::tsrx::dom::module+0x2a36>
  4b4947:      	leaq	0x140(%rsp), %r15
  4b494f:      	xorl	%eax, %eax
  4b4951:      	jmp	0x4b497e <vize_l4::lang::tsrx::dom::module+0x1cee>
  4b4953:      	nopw	%cs:(%rax,%rax)
  4b4960:      	movq	0x20(%rsp), %rax
  4b4965:      	incq	%rax
  4b4968:      	movq	0x30(%rsp), %rcx
  4b496d:      	movl	0x54(%rcx), %ebx
  4b4970:      	cmpq	0x90(%rsp), %rax
  4b4978:      	je	0x4b56c3 <vize_l4::lang::tsrx::dom::module+0x2a33>
  4b497e:      	movq	%rax, 0x20(%rsp)
  4b4983:      	imulq	$0x78, %rax, %rcx
  4b4987:      	movq	0x10(%rsp), %rax
  4b498c:      	movq	%rcx, %r14
  4b498f:      	movl	0x50(%rax,%rcx), %eax
  4b4993:      	cmpl	%eax, %ebx
  4b4995:      	ja	0x4b49e0 <vize_l4::lang::tsrx::dom::module+0x1d50>
  4b4997:      	movl	$0x0, %edx
  4b499c:      	movl	$0x1, %esi
  4b49a1:      	cmpq	%rax, 0x18(%rsp)
  4b49a6:      	jb	0x4b4a10 <vize_l4::lang::tsrx::dom::module+0x1d80>
  4b49a8:      	movl	%ebx, %esi
  4b49aa:      	movq	0x18(%rsp), %rdx
  4b49af:      	cmpq	%rsi, %rdx
  4b49b2:      	je	0x4b49c9 <vize_l4::lang::tsrx::dom::module+0x1d39>
  4b49b4:      	testq	%rsi, %rsi
  4b49b7:      	je	0x4b49c4 <vize_l4::lang::tsrx::dom::module+0x1d34>
  4b49b9:      	movq	0x8(%rsp), %rcx
  4b49be:      	cmpb	$-0x41, (%rcx,%rsi)
  4b49c2:      	jle	0x4b49e0 <vize_l4::lang::tsrx::dom::module+0x1d50>
  4b49c4:      	cmpq	%rax, %rdx
  4b49c7:      	jne	0x4b49e9 <vize_l4::lang::tsrx::dom::module+0x1d59>
  4b49c9:      	subq	%rsi, %rax
  4b49cc:      	addq	0x8(%rsp), %rsi
  4b49d1:      	movq	%rax, %rdx
  4b49d4:      	jmp	0x4b4a10 <vize_l4::lang::tsrx::dom::module+0x1d80>
  4b49d6:      	nopw	%cs:(%rax,%rax)
  4b49e0:      	xorl	%edx, %edx
  4b49e2:      	movl	$0x1, %esi
  4b49e7:      	jmp	0x4b4a10 <vize_l4::lang::tsrx::dom::module+0x1d80>
  4b49e9:      	movq	%rax, %rdx
  4b49ec:      	subq	%rsi, %rdx
  4b49ef:      	movq	0x8(%rsp), %rcx
  4b49f4:      	addq	%rcx, %rsi
  4b49f7:      	cmpb	$-0x40, (%rcx,%rax)
  4b49fb:      	movl	$0x0, %eax
  4b4a00:      	cmovlq	%rax, %rdx
  4b4a04:      	movl	$0x1, %eax
  4b4a09:      	cmovlq	%rax, %rsi
  4b4a0d:      	nopl	(%rax)
  4b4a10:      	movq	%r15, %rdi
  4b4a13:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4a18:      	movq	0xb0(%rsp), %rax
  4b4a20:      	addq	%r14, %rax
  4b4a23:      	movzbl	0x77(%rax), %ecx
  4b4a27:      	cmpb	$-0x29, %cl
  4b4a2a:      	jbe	0x4b4a40 <vize_l4::lang::tsrx::dom::module+0x1db0>
  4b4a2c:      	movq	0x60(%rax), %rcx
  4b4a30:      	movq	%rcx, 0x60(%rsp)
  4b4a35:      	movq	0x68(%rax), %rcx
  4b4a39:      	jmp	0x4b4a5d <vize_l4::lang::tsrx::dom::module+0x1dcd>
  4b4a3b:      	nopl	(%rax,%rax)
  4b4a40:      	leaq	0x60(%rax), %rdx
  4b4a44:      	movq	%rdx, 0x60(%rsp)
  4b4a49:      	addb	$0x40, %cl
  4b4a4c:      	movzbl	%cl, %ecx
  4b4a4f:      	cmpb	$0x18, %cl
  4b4a52:      	movl	$0x18, %edx
  4b4a57:      	cmovael	%edx, %ecx
  4b4a5a:      	movzbl	%cl, %ecx
  4b4a5d:      	movq	%rcx, 0x40(%rsp)
  4b4a62:      	addq	0x10(%rsp), %r14
  4b4a67:      	movq	0x8(%rax), %rbp
  4b4a6b:      	movq	0x10(%rax), %rax
  4b4a6f:      	movq	%rax, 0x68(%rsp)
  4b4a74:      	movq	%r14, 0x30(%rsp)
  4b4a79:      	movzbl	0x71(%r14), %eax
  4b4a7e:      	movb	%al, 0x70(%rsp)
  4b4a82:      	testb	%al, %al
  4b4a84:      	jne	0x4b4ac3 <vize_l4::lang::tsrx::dom::module+0x1e33>
  4b4a86:      	movl	$0x6, %edx
  4b4a8b:      	movq	%r15, %rdi
  4b4a8e:      	leaq	-0x42b325(%rip), %rsi   # 0x89770 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x4e0>
  4b4a95:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4a9a:      	movq	0x30(%rsp), %rax
  4b4a9f:      	movq	0x30(%rax), %rsi
  4b4aa3:      	movq	0x38(%rax), %rdx
  4b4aa7:      	movq	%r15, %rdi
  4b4aaa:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4aaf:      	movl	$0x3, %edx
  4b4ab4:      	movq	%r15, %rdi
  4b4ab7:      	leaq	-0x42b348(%rip), %rsi   # 0x89776 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x4e6>
  4b4abe:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4ac3:      	movl	$0x21, %edx
  4b4ac8:      	movq	%r15, %rdi
  4b4acb:      	leaq	-0x42b359(%rip), %rsi   # 0x89779 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x4e9>
  4b4ad2:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4ad7:      	movq	0x30(%rsp), %rcx
  4b4adc:      	movl	0x58(%rcx), %eax
  4b4adf:      	movl	0x5c(%rcx), %edx
  4b4ae2:      	cmpl	%edx, %eax
  4b4ae4:      	seta	%cl
  4b4ae7:      	movq	0x18(%rsp), %rdi
  4b4aec:      	cmpq	%rdx, %rdi
  4b4aef:      	setb	%sil
  4b4af3:      	orb	%cl, %sil
  4b4af6:      	movl	$0x1, %esi
  4b4afb:      	je	0x4b4b10 <vize_l4::lang::tsrx::dom::module+0x1e80>
  4b4afd:      	xorl	%edx, %edx
  4b4aff:      	jmp	0x4b4b5e <vize_l4::lang::tsrx::dom::module+0x1ece>
  4b4b01:      	nopw	%cs:(%rax,%rax)
  4b4b10:      	cmpq	%rax, %rdi
  4b4b13:      	je	0x4b4b2a <vize_l4::lang::tsrx::dom::module+0x1e9a>
  4b4b15:      	testq	%rax, %rax
  4b4b18:      	je	0x4b4b25 <vize_l4::lang::tsrx::dom::module+0x1e95>
  4b4b1a:      	movq	0x8(%rsp), %rcx
  4b4b1f:      	cmpb	$-0x41, (%rcx,%rax)
  4b4b23:      	jle	0x4b4afd <vize_l4::lang::tsrx::dom::module+0x1e6d>
  4b4b25:      	cmpq	%rdx, %rdi
  4b4b28:      	jne	0x4b4b34 <vize_l4::lang::tsrx::dom::module+0x1ea4>
  4b4b2a:      	subq	%rax, %rdx
  4b4b2d:      	addq	0x8(%rsp), %rax
  4b4b32:      	jmp	0x4b4b5b <vize_l4::lang::tsrx::dom::module+0x1ecb>
  4b4b34:      	movq	%rdx, %rcx
  4b4b37:      	subq	%rax, %rcx
  4b4b3a:      	movq	0x8(%rsp), %rsi
  4b4b3f:      	addq	%rsi, %rax
  4b4b42:      	cmpb	$-0x40, (%rsi,%rdx)
  4b4b46:      	movl	$0x0, %edx
  4b4b4b:      	cmovlq	%rdx, %rcx
  4b4b4f:      	movl	$0x1, %edx
  4b4b54:      	cmovlq	%rdx, %rax
  4b4b58:      	movq	%rcx, %rdx
  4b4b5b:      	movq	%rax, %rsi
  4b4b5e:      	movq	%r15, %rdi
  4b4b61:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4b66:      	movq	0x30(%rsp), %rdx
  4b4b6b:      	movq	(%rdx), %rsi
  4b4b6e:      	movq	0x40(%rdx), %rcx
  4b4b72:      	movl	(%rcx), %eax
  4b4b74:      	movl	0x4(%rcx), %ebx
  4b4b77:      	movq	%rsi, 0x28(%rsp)
  4b4b7c:      	testq	%rsi, %rsi
  4b4b7f:      	js	0x4b4bc0 <vize_l4::lang::tsrx::dom::module+0x1f30>
  4b4b81:      	movl	0x18(%rdx), %edx
  4b4b84:      	movl	$0x1, %esi
  4b4b89:      	cmpl	%edx, %eax
  4b4b8b:      	ja	0x4b4c00 <vize_l4::lang::tsrx::dom::module+0x1f70>
  4b4b8d:      	movq	0x18(%rsp), %rcx
  4b4b92:      	cmpq	%rdx, %rcx
  4b4b95:      	jb	0x4b4c00 <vize_l4::lang::tsrx::dom::module+0x1f70>
  4b4b97:      	cmpq	%rax, %rcx
  4b4b9a:      	je	0x4b4bb3 <vize_l4::lang::tsrx::dom::module+0x1f23>
  4b4b9c:      	testq	%rax, %rax
  4b4b9f:      	je	0x4b4bac <vize_l4::lang::tsrx::dom::module+0x1f1c>
  4b4ba1:      	movq	0x8(%rsp), %rcx
  4b4ba6:      	cmpb	$-0x41, (%rcx,%rax)
  4b4baa:      	jle	0x4b4c00 <vize_l4::lang::tsrx::dom::module+0x1f70>
  4b4bac:      	cmpq	%rdx, 0x18(%rsp)
  4b4bb1:      	jne	0x4b4c04 <vize_l4::lang::tsrx::dom::module+0x1f74>
  4b4bb3:      	subq	%rax, %rdx
  4b4bb6:      	addq	0x8(%rsp), %rax
  4b4bbb:      	jmp	0x4b4c2b <vize_l4::lang::tsrx::dom::module+0x1f9b>
  4b4bbd:      	nopl	(%rax)
  4b4bc0:      	cmpl	%ebx, %eax
  4b4bc2:      	seta	%cl
  4b4bc5:      	movq	0x18(%rsp), %rdi
  4b4bca:      	cmpq	%rbx, %rdi
  4b4bcd:      	setb	%dl
  4b4bd0:      	orb	%cl, %dl
  4b4bd2:      	movl	$0x1, %esi
  4b4bd7:      	jne	0x4b4c90 <vize_l4::lang::tsrx::dom::module+0x2000>
  4b4bdd:      	cmpq	%rax, %rdi
  4b4be0:      	je	0x4b4c80 <vize_l4::lang::tsrx::dom::module+0x1ff0>
  4b4be6:      	testq	%rax, %rax
  4b4be9:      	je	0x4b4c79 <vize_l4::lang::tsrx::dom::module+0x1fe9>
  4b4bef:      	movq	0x8(%rsp), %rcx
  4b4bf4:      	cmpb	$-0x41, (%rcx,%rax)
  4b4bf8:      	jg	0x4b4c79 <vize_l4::lang::tsrx::dom::module+0x1fe9>
  4b4bfa:      	jmp	0x4b4c90 <vize_l4::lang::tsrx::dom::module+0x2000>
  4b4bff:      	nop
  4b4c00:      	xorl	%edx, %edx
  4b4c02:      	jmp	0x4b4c2e <vize_l4::lang::tsrx::dom::module+0x1f9e>
  4b4c04:      	movq	%rdx, %rcx
  4b4c07:      	subq	%rax, %rcx
  4b4c0a:      	movq	0x8(%rsp), %rsi
  4b4c0f:      	addq	%rsi, %rax
  4b4c12:      	cmpb	$-0x40, (%rsi,%rdx)
  4b4c16:      	movl	$0x0, %edx
  4b4c1b:      	cmovlq	%rdx, %rcx
  4b4c1f:      	movl	$0x1, %edx
  4b4c24:      	cmovlq	%rdx, %rax
  4b4c28:      	movq	%rcx, %rdx
  4b4c2b:      	movq	%rax, %rsi
  4b4c2e:      	movq	%r15, %rdi
  4b4c31:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4c36:      	movl	$0x7, %edx
  4b4c3b:      	movq	%r15, %rdi
  4b4c3e:      	leaq	-0x42b8b7(%rip), %rsi   # 0x8938e <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0xfe>
  4b4c45:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4c4a:      	movl	$0x1, %esi
  4b4c4f:      	cmpq	%rbx, 0x18(%rsp)
  4b4c54:      	jb	0x4b4c90 <vize_l4::lang::tsrx::dom::module+0x2000>
  4b4c56:      	movq	0x30(%rsp), %rax
  4b4c5b:      	movl	0x1c(%rax), %eax
  4b4c5e:      	cmpl	%ebx, %eax
  4b4c60:      	ja	0x4b4c90 <vize_l4::lang::tsrx::dom::module+0x2000>
  4b4c62:      	cmpq	%rax, 0x18(%rsp)
  4b4c67:      	je	0x4b4c80 <vize_l4::lang::tsrx::dom::module+0x1ff0>
  4b4c69:      	testq	%rax, %rax
  4b4c6c:      	je	0x4b4c79 <vize_l4::lang::tsrx::dom::module+0x1fe9>
  4b4c6e:      	movq	0x8(%rsp), %rcx
  4b4c73:      	cmpb	$-0x41, (%rcx,%rax)
  4b4c77:      	jle	0x4b4c90 <vize_l4::lang::tsrx::dom::module+0x2000>
  4b4c79:      	cmpq	%rbx, 0x18(%rsp)
  4b4c7e:      	jne	0x4b4cf7 <vize_l4::lang::tsrx::dom::module+0x2067>
  4b4c80:      	subq	%rax, %rbx
  4b4c83:      	addq	0x8(%rsp), %rax
  4b4c88:      	movq	%rax, %rsi
  4b4c8b:      	jmp	0x4b4c92 <vize_l4::lang::tsrx::dom::module+0x2002>
  4b4c8d:      	nopl	(%rax)
  4b4c90:      	xorl	%ebx, %ebx
  4b4c92:      	movq	%r15, %rdi
  4b4c95:      	movq	%rbx, %rdx
  4b4c98:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4c9d:      	movq	0x30(%rsp), %rcx
  4b4ca2:      	movl	0x60(%rcx), %eax
  4b4ca5:      	movl	0x64(%rcx), %r14d
  4b4ca9:      	cmpl	%r14d, %eax
  4b4cac:      	seta	%cl
  4b4caf:      	movq	0x18(%rsp), %rdi
  4b4cb4:      	cmpq	%r14, %rdi
  4b4cb7:      	setb	%dl
  4b4cba:      	orb	%cl, %dl
  4b4cbc:      	movl	$0x1, %esi
  4b4cc1:      	je	0x4b4cd0 <vize_l4::lang::tsrx::dom::module+0x2040>
  4b4cc3:      	xorl	%edx, %edx
  4b4cc5:      	jmp	0x4b4d4e <vize_l4::lang::tsrx::dom::module+0x20be>
  4b4cca:      	nopw	(%rax,%rax)
  4b4cd0:      	cmpq	%rax, %rdi
  4b4cd3:      	je	0x4b4cea <vize_l4::lang::tsrx::dom::module+0x205a>
  4b4cd5:      	testq	%rax, %rax
  4b4cd8:      	je	0x4b4ce5 <vize_l4::lang::tsrx::dom::module+0x2055>
  4b4cda:      	movq	0x8(%rsp), %rcx
  4b4cdf:      	cmpb	$-0x41, (%rcx,%rax)
  4b4ce3:      	jle	0x4b4cc3 <vize_l4::lang::tsrx::dom::module+0x2033>
  4b4ce5:      	cmpq	%r14, %rdi
  4b4ce8:      	jne	0x4b4d26 <vize_l4::lang::tsrx::dom::module+0x2096>
  4b4cea:      	movq	%r14, %rdx
  4b4ced:      	subq	%rax, %rdx
  4b4cf0:      	addq	0x8(%rsp), %rax
  4b4cf5:      	jmp	0x4b4d4b <vize_l4::lang::tsrx::dom::module+0x20bb>
  4b4cf7:      	movq	%rbx, %rcx
  4b4cfa:      	subq	%rax, %rcx
  4b4cfd:      	movq	0x8(%rsp), %rdx
  4b4d02:      	addq	%rdx, %rax
  4b4d05:      	cmpb	$-0x40, (%rdx,%rbx)
  4b4d09:      	movl	$0x0, %edx
  4b4d0e:      	cmovlq	%rdx, %rcx
  4b4d12:      	movl	$0x1, %edx
  4b4d17:      	cmovlq	%rdx, %rax
  4b4d1b:      	movq	%rax, %rsi
  4b4d1e:      	movq	%rcx, %rbx
  4b4d21:      	jmp	0x4b4c92 <vize_l4::lang::tsrx::dom::module+0x2002>
  4b4d26:      	movq	%r14, %rdx
  4b4d29:      	subq	%rax, %rdx
  4b4d2c:      	movq	0x8(%rsp), %rcx
  4b4d31:      	addq	%rcx, %rax
  4b4d34:      	cmpb	$-0x40, (%rcx,%r14)
  4b4d39:      	movl	$0x0, %ecx
  4b4d3e:      	cmovlq	%rcx, %rdx
  4b4d42:      	movl	$0x1, %ecx
  4b4d47:      	cmovlq	%rcx, %rax
  4b4d4b:      	movq	%rax, %rsi
  4b4d4e:      	movq	%r15, %rdi
  4b4d51:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4d56:      	movq	0x30(%rsp), %rsi
  4b4d5b:      	movq	0x48(%rsi), %rax
  4b4d5f:      	movq	0x68(%rsi), %rcx
  4b4d63:      	movq	%rcx, 0xc0(%rsp)
  4b4d6b:      	testq	%rcx, %rcx
  4b4d6e:      	je	0x4b4e10 <vize_l4::lang::tsrx::dom::module+0x2180>
  4b4d74:      	leaq	0x10(%rax), %rdx
  4b4d78:      	addq	$0x14, %rax
  4b4d7c:      	movl	0x54(%rsi), %ecx
  4b4d7f:      	movl	%ecx, 0x230(%rsp)
  4b4d86:      	movl	$0x1, %ecx
  4b4d8b:      	movq	%rcx, 0xb8(%rsp)
  4b4d93:      	movq	$0x0, 0x98(%rsp)
  4b4d9f:      	movq	%rax, %rcx
  4b4da2:      	movl	(%rdx), %r12d
  4b4da5:      	movl	(%rcx), %eax
  4b4da7:      	cmpq	$0x0, 0x28(%rsp)
  4b4dad:      	movq	%rax, 0x380(%rsp)
  4b4db5:      	js	0x4b4e56 <vize_l4::lang::tsrx::dom::module+0x21c6>
  4b4dbb:      	movq	%rsi, %rax
  4b4dbe:      	movq	0x20(%rsi), %rbx
  4b4dc2:      	testq	%rbx, %rbx
  4b4dc5:      	je	0x4b4e53 <vize_l4::lang::tsrx::dom::module+0x21c3>
  4b4dcb:      	movq	0x28(%rax), %r13
  4b4dcf:      	movl	$0x8, %edx
  4b4dd4:      	movq	%r15, %rdi
  4b4dd7:      	leaq	-0x46f7be(%rip), %rsi   # 0x45620 <anon.f66c6e6888ea2b1cca1a5c4361b958af.116.llvm.12275184915822609776+0x8>
  4b4dde:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4de3:      	movq	%r15, %rdi
  4b4de6:      	movq	%rbx, %rsi
  4b4de9:      	movq	%r13, %rdx
  4b4dec:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4df1:      	movl	$0xf, %edx
  4b4df6:      	movq	%r15, %rdi
  4b4df9:      	leaq	-0x42b632(%rip), %rsi   # 0x897ce <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x53e>
  4b4e00:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4e05:      	incl	%r14d
  4b4e08:      	movq	0x30(%rsp), %rsi
  4b4e0d:      	jmp	0x4b4e56 <vize_l4::lang::tsrx::dom::module+0x21c6>
  4b4e0f:      	nop
  4b4e10:      	cmpl	$0x2, (%rax)
  4b4e13:      	jne	0x4b513b <vize_l4::lang::tsrx::dom::module+0x24ab>
  4b4e19:      	movq	0x8(%rax), %rcx
  4b4e1d:      	movq	(%rcx), %rdx
  4b4e20:      	cmpq	$-0x1, %rdx
  4b4e24:      	je	0x4b513b <vize_l4::lang::tsrx::dom::module+0x24ab>
  4b4e2a:      	movq	%rsi, %rdi
  4b4e2d:      	movl	0x10(%rax), %r14d
  4b4e31:      	movq	0x8(%rcx), %rcx
  4b4e35:      	leaq	-0x42bbc8(%rip), %rsi   # 0x89274 <anon.6c8ca2e4bc3c0f0af14bd66e80fed6d1.166.llvm.8812204674500650512+0x32d>
  4b4e3c:      	movslq	(%rsi,%rdx,4), %rdx
  4b4e40:      	addq	%rsi, %rdx
  4b4e43:      	jmpq	*%rdx
  4b4e45:      	leaq	0x18(%rcx), %rdx
  4b4e49:      	movl	$0x1c, %esi
  4b4e4e:      	jmp	0x4b564b <vize_l4::lang::tsrx::dom::module+0x29bb>
  4b4e53:      	movq	%rax, %rsi
  4b4e56:      	movq	%r12, 0x58(%rsp)
  4b4e5b:      	imulq	$0x38, 0x68(%rsp), %rax
  4b4e61:      	addq	%rbp, %rax
  4b4e64:      	movq	%rbp, 0x3a0(%rsp)
  4b4e6c:      	movq	%rax, 0x3a8(%rsp)
  4b4e74:      	movq	%rsi, 0x3b0(%rsp)
  4b4e7c:      	leaq	0x6b0(%rsp), %rdi
  4b4e84:      	leaq	0x3a0(%rsp), %rsi
  4b4e8c:      	callq	0x42a360 <<alloc::vec::Vec<(&vize_l4::lang::tsrx::names::Read, &vize_l4::lang::tsrx::props::Prop)> as alloc::vec::spec_from_iter_nested::SpecFromIterNested<(&vize_l4::lang::tsrx::names::Read, &vize_l4::lang::tsrx::props::Prop), core::iter::adapters::filter_map::FilterMap<core::iter::adapters::filter::Filter<core::slice::iter::Iter<vize_l4::lang::tsrx::names::Read>, vize_l4::lang::tsrx::dom::body::{closure#0}>, vize_l4::lang::tsrx::dom::body::{closure#1}>>>::from_iter>
  4b4e91:      	movq	0x6b8(%rsp), %rdi
  4b4e99:      	movq	0x6c0(%rsp), %rbx
  4b4ea1:      	leaq	0x3f(%rsp), %rax
  4b4ea6:      	movq	%rax, 0x3a0(%rsp)
  4b4eae:      	cmpq	$0x2, %rbx
  4b4eb2:      	jae	0x4b567f <vize_l4::lang::tsrx::dom::module+0x29ef>
  4b4eb8:      	movq	0x6b0(%rsp), %rax
  4b4ec0:      	testq	%rbx, %rbx
  4b4ec3:      	je	0x4b4fdb <vize_l4::lang::tsrx::dom::module+0x234b>
  4b4ec9:      	movq	%rax, 0x68(%rsp)
  4b4ece:      	shlq	$0x4, %rbx
  4b4ed2:      	addq	%rdi, %rbx
  4b4ed5:      	movq	%rdi, 0xa8(%rsp)
  4b4edd:      	movq	%rdi, %r13
  4b4ee0:      	movq	(%r13), %r12
  4b4ee4:      	movq	0x8(%r13), %rbp
  4b4ee8:      	movl	0x28(%r12), %edx
  4b4eed:      	cmpl	%edx, %r14d
  4b4ef0:      	seta	%al
  4b4ef3:      	movq	0x18(%rsp), %rdi
  4b4ef8:      	cmpq	%rdx, %rdi
  4b4efb:      	setb	%cl
  4b4efe:      	orb	%al, %cl
  4b4f00:      	movl	$0x1, %esi
  4b4f05:      	je	0x4b4f10 <vize_l4::lang::tsrx::dom::module+0x2280>
  4b4f07:      	xorl	%edx, %edx
  4b4f09:      	jmp	0x4b4f63 <vize_l4::lang::tsrx::dom::module+0x22d3>
  4b4f0b:      	nopl	(%rax,%rax)
  4b4f10:      	movl	%r14d, %eax
  4b4f13:      	cmpq	%rax, %rdi
  4b4f16:      	je	0x4b4f2f <vize_l4::lang::tsrx::dom::module+0x229f>
  4b4f18:      	testq	%rax, %rax
  4b4f1b:      	je	0x4b4f28 <vize_l4::lang::tsrx::dom::module+0x2298>
  4b4f1d:      	movq	0x8(%rsp), %rcx
  4b4f22:      	cmpb	$-0x41, (%rcx,%rax)
  4b4f26:      	jle	0x4b4f07 <vize_l4::lang::tsrx::dom::module+0x2277>
  4b4f28:      	cmpq	%rdx, 0x18(%rsp)
  4b4f2d:      	jne	0x4b4f39 <vize_l4::lang::tsrx::dom::module+0x22a9>
  4b4f2f:      	subq	%rax, %rdx
  4b4f32:      	addq	0x8(%rsp), %rax
  4b4f37:      	jmp	0x4b4f60 <vize_l4::lang::tsrx::dom::module+0x22d0>
  4b4f39:      	movq	%rdx, %rcx
  4b4f3c:      	subq	%rax, %rcx
  4b4f3f:      	movq	0x8(%rsp), %rsi
  4b4f44:      	addq	%rsi, %rax
  4b4f47:      	cmpb	$-0x40, (%rsi,%rdx)
  4b4f4b:      	movl	$0x0, %edx
  4b4f50:      	cmovlq	%rdx, %rcx
  4b4f54:      	movl	$0x1, %edx
  4b4f59:      	cmovlq	%rdx, %rax
  4b4f5d:      	movq	%rcx, %rdx
  4b4f60:      	movq	%rax, %rsi
  4b4f63:      	movq	%r15, %rdi
  4b4f66:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4f6b:      	cmpl	$0x2, (%r12)
  4b4f70:      	jne	0x4b4f98 <vize_l4::lang::tsrx::dom::module+0x2308>
  4b4f72:      	movq	0x18(%r12), %rsi
  4b4f77:      	movq	0x20(%r12), %rdx
  4b4f7c:      	movq	%r15, %rdi
  4b4f7f:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4f84:      	movl	$0x2, %edx
  4b4f89:      	movq	%r15, %rdi
  4b4f8c:      	leaq	-0x42b7b6(%rip), %rsi   # 0x897dd <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x54d>
  4b4f93:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4f98:      	movl	$0x8, %edx
  4b4f9d:      	movq	%r15, %rdi
  4b4fa0:      	leaq	-0x46f357(%rip), %rsi   # 0x45c50 <anon.f00749f8e7441ee64c7553d87068eadf.30.llvm.5240285629936039911>
  4b4fa7:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4fac:      	movq	(%rbp), %rsi
  4b4fb0:      	movq	0x8(%rbp), %rdx
  4b4fb4:      	movq	%r15, %rdi
  4b4fb7:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b4fbc:      	movl	0x2c(%r12), %r14d
  4b4fc1:      	addq	$0x10, %r13
  4b4fc5:      	cmpq	%rbx, %r13
  4b4fc8:      	jne	0x4b4ee0 <vize_l4::lang::tsrx::dom::module+0x2250>
  4b4fce:      	movq	0xa8(%rsp), %rdi
  4b4fd6:      	movq	0x68(%rsp), %rax
  4b4fdb:      	testq	%rax, %rax
  4b4fde:      	movq	0x18(%rsp), %rbx
  4b4fe3:      	movq	0x58(%rsp), %r13
  4b4fe8:      	je	0x4b4ff0 <vize_l4::lang::tsrx::dom::module+0x2360>
  4b4fea:      	callq	*0x477d8(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b4ff0:      	movl	$0x1, %esi
  4b4ff5:      	cmpq	%r13, %rbx
  4b4ff8:      	jb	0x4b5030 <vize_l4::lang::tsrx::dom::module+0x23a0>
  4b4ffa:      	cmpl	%r13d, %r14d
  4b4ffd:      	ja	0x4b5030 <vize_l4::lang::tsrx::dom::module+0x23a0>
  4b4fff:      	movl	%r14d, %eax
  4b5002:      	cmpq	%rax, %rbx
  4b5005:      	je	0x4b501c <vize_l4::lang::tsrx::dom::module+0x238c>
  4b5007:      	testl	%r14d, %r14d
  4b500a:      	je	0x4b5017 <vize_l4::lang::tsrx::dom::module+0x2387>
  4b500c:      	movq	0x8(%rsp), %rcx
  4b5011:      	cmpb	$-0x41, (%rcx,%rax)
  4b5015:      	jle	0x4b5030 <vize_l4::lang::tsrx::dom::module+0x23a0>
  4b5017:      	cmpq	%r13, %rbx
  4b501a:      	jne	0x4b5035 <vize_l4::lang::tsrx::dom::module+0x23a5>
  4b501c:      	subq	%rax, %r13
  4b501f:      	addq	0x8(%rsp), %rax
  4b5024:      	jmp	0x4b505d <vize_l4::lang::tsrx::dom::module+0x23cd>
  4b5026:      	nopw	%cs:(%rax,%rax)
  4b5030:      	xorl	%r13d, %r13d
  4b5033:      	jmp	0x4b5060 <vize_l4::lang::tsrx::dom::module+0x23d0>
  4b5035:      	movq	%r13, %rcx
  4b5038:      	subq	%rax, %rcx
  4b503b:      	movq	0x8(%rsp), %rdx
  4b5040:      	addq	%rdx, %rax
  4b5043:      	cmpb	$-0x40, (%rdx,%r13)
  4b5048:      	movl	$0x0, %edx
  4b504d:      	cmovlq	%rdx, %rcx
  4b5051:      	movl	$0x1, %edx
  4b5056:      	cmovlq	%rdx, %rax
  4b505a:      	movq	%rcx, %r13
  4b505d:      	movq	%rax, %rsi
  4b5060:      	movq	%r15, %rdi
  4b5063:      	movq	%r13, %rdx
  4b5066:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b506b:      	movq	%r15, %rdi
  4b506e:      	movq	0xb8(%rsp), %rsi
  4b5076:      	movq	0x98(%rsp), %rdx
  4b507e:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5083:      	movq	%r15, %rdi
  4b5086:      	movq	0x60(%rsp), %rsi
  4b508b:      	movq	0x40(%rsp), %rdx
  4b5090:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5095:      	cmpq	$0x0, 0xc0(%rsp)
  4b509e:      	jne	0x4b50ae <vize_l4::lang::tsrx::dom::module+0x241e>
  4b50a0:      	movq	%r15, %rdi
  4b50a3:      	movl	$0x3b, %esi
  4b50a8:      	callq	*0x4787a(%rip)          # 0x4fc928 <writev+0x4fc928>
  4b50ae:      	movl	0x230(%rsp), %eax
  4b50b5:      	movl	%eax, %edx
  4b50b7:      	movl	$0x1, %esi
  4b50bc:      	movq	0x18(%rsp), %rcx
  4b50c1:      	cmpq	%rdx, %rcx
  4b50c4:      	jb	0x4b5100 <vize_l4::lang::tsrx::dom::module+0x2470>
  4b50c6:      	movq	0x380(%rsp), %rdi
  4b50ce:      	cmpl	%eax, %edi
  4b50d0:      	ja	0x4b5100 <vize_l4::lang::tsrx::dom::module+0x2470>
  4b50d2:      	cmpq	%rdi, %rcx
  4b50d5:      	je	0x4b50ec <vize_l4::lang::tsrx::dom::module+0x245c>
  4b50d7:      	testq	%rdi, %rdi
  4b50da:      	je	0x4b50e7 <vize_l4::lang::tsrx::dom::module+0x2457>
  4b50dc:      	movq	0x8(%rsp), %rax
  4b50e1:      	cmpb	$-0x41, (%rax,%rdi)
  4b50e5:      	jle	0x4b5100 <vize_l4::lang::tsrx::dom::module+0x2470>
  4b50e7:      	cmpq	%rdx, %rcx
  4b50ea:      	jne	0x4b5104 <vize_l4::lang::tsrx::dom::module+0x2474>
  4b50ec:      	subq	%rdi, %rdx
  4b50ef:      	addq	0x8(%rsp), %rdi
  4b50f4:      	jmp	0x4b512b <vize_l4::lang::tsrx::dom::module+0x249b>
  4b50f6:      	nopw	%cs:(%rax,%rax)
  4b5100:      	xorl	%edx, %edx
  4b5102:      	jmp	0x4b512e <vize_l4::lang::tsrx::dom::module+0x249e>
  4b5104:      	movq	%rdx, %rax
  4b5107:      	subq	%rdi, %rax
  4b510a:      	movq	0x8(%rsp), %rcx
  4b510f:      	addq	%rcx, %rdi
  4b5112:      	cmpb	$-0x40, (%rcx,%rdx)
  4b5116:      	movl	$0x0, %ecx
  4b511b:      	cmovlq	%rcx, %rax
  4b511f:      	movl	$0x1, %ecx
  4b5124:      	cmovlq	%rcx, %rdi
  4b5128:      	movq	%rax, %rdx
  4b512b:      	movq	%rdi, %rsi
  4b512e:      	movq	%r15, %rdi
  4b5131:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5136:      	movq	0x30(%rsp), %rsi
  4b513b:      	leaq	0x3a0(%rsp), %rdi
  4b5143:      	callq	0x415340 <<vize_l4::lang::tsrx::props::Props>::declared>
  4b5148:      	cmpq	$0x0, 0x28(%rsp)
  4b514e:      	sets	%al
  4b5151:      	movq	0x30(%rsp), %rcx
  4b5156:      	cmpq	$0x0, 0x20(%rcx)
  4b515b:      	sete	%bl
  4b515e:      	orb	%al, %bl
  4b5160:      	movq	0x3b0(%rsp), %rbp
  4b5168:      	testq	%rbp, %rbp
  4b516b:      	je	0x4b5190 <vize_l4::lang::tsrx::dom::module+0x2500>
  4b516d:      	movl	$0x4, %edx
  4b5172:      	movq	%r15, %rdi
  4b5175:      	leaq	-0x468b64(%rip), %rsi   # 0x4c618 <anon.4116400fa06ee5a3be16ed779089a86f.62.llvm.15139094919888602704+0x8>
  4b517c:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5181:      	testb	%bl, %bl
  4b5183:      	je	0x4b51ac <vize_l4::lang::tsrx::dom::module+0x251c>
  4b5185:      	jmp	0x4b51dd <vize_l4::lang::tsrx::dom::module+0x254d>
  4b5187:      	nopw	(%rax,%rax)
  4b5190:      	testb	%bl, %bl
  4b5192:      	jne	0x4b55d7 <vize_l4::lang::tsrx::dom::module+0x2947>
  4b5198:      	movl	$0x4, %edx
  4b519d:      	movq	%r15, %rdi
  4b51a0:      	leaq	-0x468b8f(%rip), %rsi   # 0x4c618 <anon.4116400fa06ee5a3be16ed779089a86f.62.llvm.15139094919888602704+0x8>
  4b51a7:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b51ac:      	movl	$0x13, %edx
  4b51b1:      	movq	%r15, %rdi
  4b51b4:      	leaq	-0x42b978(%rip), %rsi   # 0x89843 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x5b3>
  4b51bb:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b51c0:      	testq	%rbp, %rbp
  4b51c3:      	je	0x4b55c3 <vize_l4::lang::tsrx::dom::module+0x2933>
  4b51c9:      	movl	$0x2, %edx
  4b51ce:      	movq	%r15, %rdi
  4b51d1:      	leaq	-0x42be4c(%rip), %rsi   # 0x8938c <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0xfc>
  4b51d8:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b51dd:      	movq	0x3a8(%rsp), %r12
  4b51e5:      	movl	$0x8, %edx
  4b51ea:      	testq	%rbp, %rbp
  4b51ed:      	je	0x4b5220 <vize_l4::lang::tsrx::dom::module+0x2590>
  4b51ef:      	leaq	(,%rbp,8), %rax
  4b51f7:      	leaq	(%rax,%rax,2), %rax
  4b51fb:      	xorl	%ecx, %ecx
  4b51fd:      	nopl	(%rax)
  4b5200:      	cmpq	$0x0, 0x10(%r12,%rcx)
  4b5206:      	sete	%r13b
  4b520a:      	jne	0x4b522c <vize_l4::lang::tsrx::dom::module+0x259c>
  4b520c:      	addq	$0x18, %rcx
  4b5210:      	cmpq	%rcx, %rax
  4b5213:      	jne	0x4b5200 <vize_l4::lang::tsrx::dom::module+0x2570>
  4b5215:      	leaq	-0x46f87c(%rip), %rsi   # 0x459a0 <anon.6c8ca2e4bc3c0f0af14bd66e80fed6d1.133.llvm.8812204674500650512+0x8>
  4b521c:      	jmp	0x4b5238 <vize_l4::lang::tsrx::dom::module+0x25a8>
  4b521e:      	nop
  4b5220:      	movb	$0x1, %r13b
  4b5223:      	leaq	-0x46f88a(%rip), %rsi   # 0x459a0 <anon.6c8ca2e4bc3c0f0af14bd66e80fed6d1.133.llvm.8812204674500650512+0x8>
  4b522a:      	jmp	0x4b5238 <vize_l4::lang::tsrx::dom::module+0x25a8>
  4b522c:      	movl	$0x9, %edx
  4b5231:      	leaq	-0x42b9e2(%rip), %rsi   # 0x89856 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x5c6>
  4b5238:      	movq	%r15, %rdi
  4b523b:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5240:      	leaq	(,%rbp,2), %rax
  4b5248:      	addq	%rbp, %rax
  4b524b:      	leaq	(%r12,%rax,8), %r14
  4b524f:      	leaq	0x18(%r12), %rbx
  4b5254:      	movq	(%r12), %rsi
  4b5258:      	movq	0x8(%r12), %rdx
  4b525d:      	testb	%r13b, %r13b
  4b5260:      	je	0x4b52c0 <vize_l4::lang::tsrx::dom::module+0x2630>
  4b5262:      	movq	%r15, %rdi
  4b5265:      	callq	*0x49da5(%rip)          # 0x4ff010 <writev+0x4ff010>
  4b526b:      	movl	$0x1, %eax
  4b5270:      	movq	%rax, 0x28(%rsp)
  4b5275:      	cmpq	$0x1, %rbp
  4b5279:      	je	0x4b52ad <vize_l4::lang::tsrx::dom::module+0x261d>
  4b527b:      	nopl	(%rax,%rax)
  4b5280:      	movl	$0x2, %edx
  4b5285:      	movq	%r15, %rdi
  4b5288:      	leaq	-0x42bf03(%rip), %rsi   # 0x8938c <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0xfc>
  4b528f:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5294:      	movq	(%rbx), %rsi
  4b5297:      	movq	0x8(%rbx), %rdx
  4b529b:      	movq	%r15, %rdi
  4b529e:      	callq	*0x49d6c(%rip)          # 0x4ff010 <writev+0x4ff010>
  4b52a4:      	addq	$0x18, %rbx
  4b52a8:      	cmpq	%r14, %rbx
  4b52ab:      	jne	0x4b5280 <vize_l4::lang::tsrx::dom::module+0x25f0>
  4b52ad:      	leaq	-0x42bf29(%rip), %rsi   # 0x8938b <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0xfb>
  4b52b4:      	jmp	0x4b55b6 <vize_l4::lang::tsrx::dom::module+0x2926>
  4b52b9:      	nopl	(%rax)
  4b52c0:      	movq	%r15, %rdi
  4b52c3:      	callq	*0x49d47(%rip)          # 0x4ff010 <writev+0x4ff010>
  4b52c9:      	movl	$0x2, %edx
  4b52ce:      	movq	%r15, %rdi
  4b52d1:      	leaq	-0x42bafb(%rip), %rsi   # 0x897dd <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x54d>
  4b52d8:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b52dd:      	movq	0x10(%r12), %r13
  4b52e2:      	testq	%r13, %r13
  4b52e5:      	je	0x4b53b3 <vize_l4::lang::tsrx::dom::module+0x2723>
  4b52eb:      	movl	$0x2, %edx
  4b52f0:      	movq	%r15, %rdi
  4b52f3:      	leaq	-0x42bb60(%rip), %rsi   # 0x8979a <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x50a>
  4b52fa:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b52ff:      	cmpb	$0x1, 0x20(%r13)
  4b5304:      	jne	0x4b531a <vize_l4::lang::tsrx::dom::module+0x268a>
  4b5306:      	movl	$0x10, %edx
  4b530b:      	movq	%r15, %rdi
  4b530e:      	leaq	-0x470975(%rip), %rsi   # 0x449a0 <anon.f66c6e6888ea2b1cca1a5c4361b958af.39.llvm.12275184915822609776+0x60>
  4b5315:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b531a:      	movq	(%r13), %r12
  4b531e:      	testq	%r12, %r12
  4b5321:      	je	0x4b5364 <vize_l4::lang::tsrx::dom::module+0x26d4>
  4b5323:      	movq	0x8(%r13), %rax
  4b5327:      	movq	%rax, 0x28(%rsp)
  4b532c:      	movl	$0x6, %edx
  4b5331:      	movq	%r15, %rdi
  4b5334:      	leaq	-0x42bb9f(%rip), %rsi   # 0x8979c <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x50c>
  4b533b:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5340:      	movq	%r15, %rdi
  4b5343:      	movq	%r12, %rsi
  4b5346:      	movq	0x28(%rsp), %rdx
  4b534b:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5350:      	movl	$0x2, %edx
  4b5355:      	movq	%r15, %rdi
  4b5358:      	leaq	-0x42bfd3(%rip), %rsi   # 0x8938c <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0xfc>
  4b535f:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5364:      	movl	$0x9, %edx
  4b5369:      	movq	%r15, %rdi
  4b536c:      	leaq	-0x42bbd1(%rip), %rsi   # 0x897a2 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x512>
  4b5373:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5378:      	cmpb	$0x0, 0x21(%r13)
  4b537d:      	je	0x4b53c2 <vize_l4::lang::tsrx::dom::module+0x2732>
  4b537f:      	movl	$0x7, %edx
  4b5384:      	movq	%r15, %rdi
  4b5387:      	leaq	-0x42bbe3(%rip), %rsi   # 0x897ab <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x51b>
  4b538e:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5393:      	movq	0x10(%r13), %rsi
  4b5397:      	movq	0x18(%r13), %rdx
  4b539b:      	movq	%r15, %rdi
  4b539e:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b53a3:      	movq	%r15, %rdi
  4b53a6:      	movl	$0x29, %esi
  4b53ab:      	callq	*0x47577(%rip)          # 0x4fc928 <writev+0x4fc928>
  4b53b1:      	jmp	0x4b53d2 <vize_l4::lang::tsrx::dom::module+0x2742>
  4b53b3:      	movl	$0x4, %r12d
  4b53b9:      	leaq	-0x468f10(%rip), %rsi   # 0x4c4b0 <anon.40b6a71b19c7dfc2b0caf0d74984ec07.0.llvm.6500254443474248067>
  4b53c0:      	jmp	0x4b5403 <vize_l4::lang::tsrx::dom::module+0x2773>
  4b53c2:      	movq	0x10(%r13), %rsi
  4b53c6:      	movq	0x18(%r13), %rdx
  4b53ca:      	movq	%r15, %rdi
  4b53cd:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b53d2:      	movl	$0x2, %r12d
  4b53d8:      	cmpb	$0x1, 0x22(%r13)
  4b53dd:      	jne	0x4b53fc <vize_l4::lang::tsrx::dom::module+0x276c>
  4b53df:      	movl	$0x13, %edx
  4b53e4:      	movq	%r15, %rdi
  4b53e7:      	leaq	-0x42bc3c(%rip), %rsi   # 0x897b2 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x522>
  4b53ee:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b53f3:      	leaq	-0x42bc35(%rip), %rsi   # 0x897c5 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x535>
  4b53fa:      	jmp	0x4b5403 <vize_l4::lang::tsrx::dom::module+0x2773>
  4b53fc:      	leaq	-0x42bc3e(%rip), %rsi   # 0x897c5 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x535>
  4b5403:      	movq	%r15, %rdi
  4b5406:      	movq	%r12, %rdx
  4b5409:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b540e:      	movl	$0x2, %eax
  4b5413:      	movq	%rax, 0x28(%rsp)
  4b5418:      	cmpq	$0x1, %rbp
  4b541c:      	je	0x4b55af <vize_l4::lang::tsrx::dom::module+0x291f>
  4b5422:      	nopw	%cs:(%rax,%rax)
  4b5430:      	movl	$0x2, %edx
  4b5435:      	movq	%r15, %rdi
  4b5438:      	leaq	-0x42c0b3(%rip), %rsi   # 0x8938c <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0xfc>
  4b543f:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5444:      	movq	(%rbx), %rsi
  4b5447:      	movq	0x8(%rbx), %rdx
  4b544b:      	movq	%r15, %rdi
  4b544e:      	callq	*0x49bbc(%rip)          # 0x4ff010 <writev+0x4ff010>
  4b5454:      	movl	$0x2, %edx
  4b5459:      	movq	%r15, %rdi
  4b545c:      	leaq	-0x42bc86(%rip), %rsi   # 0x897dd <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x54d>
  4b5463:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5468:      	movq	0x10(%rbx), %r12
  4b546c:      	testq	%r12, %r12
  4b546f:      	je	0x4b5540 <vize_l4::lang::tsrx::dom::module+0x28b0>
  4b5475:      	movl	$0x2, %edx
  4b547a:      	movq	%r15, %rdi
  4b547d:      	leaq	-0x42bcea(%rip), %rsi   # 0x8979a <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x50a>
  4b5484:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5489:      	cmpb	$0x0, 0x20(%r12)
  4b548f:      	je	0x4b54a5 <vize_l4::lang::tsrx::dom::module+0x2815>
  4b5491:      	movl	$0x10, %edx
  4b5496:      	movq	%r15, %rdi
  4b5499:      	leaq	-0x470b00(%rip), %rsi   # 0x449a0 <anon.f66c6e6888ea2b1cca1a5c4361b958af.39.llvm.12275184915822609776+0x60>
  4b54a0:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b54a5:      	movq	(%r12), %r13
  4b54a9:      	testq	%r13, %r13
  4b54ac:      	je	0x4b54e9 <vize_l4::lang::tsrx::dom::module+0x2859>
  4b54ae:      	movq	0x8(%r12), %rbp
  4b54b3:      	movl	$0x6, %edx
  4b54b8:      	movq	%r15, %rdi
  4b54bb:      	leaq	-0x42bd26(%rip), %rsi   # 0x8979c <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x50c>
  4b54c2:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b54c7:      	movq	%r15, %rdi
  4b54ca:      	movq	%r13, %rsi
  4b54cd:      	movq	%rbp, %rdx
  4b54d0:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b54d5:      	movl	$0x2, %edx
  4b54da:      	movq	%r15, %rdi
  4b54dd:      	leaq	-0x42c158(%rip), %rsi   # 0x8938c <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0xfc>
  4b54e4:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b54e9:      	movl	$0x9, %edx
  4b54ee:      	movq	%r15, %rdi
  4b54f1:      	leaq	-0x42bd56(%rip), %rsi   # 0x897a2 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x512>
  4b54f8:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b54fd:      	cmpb	$0x0, 0x21(%r12)
  4b5503:      	je	0x4b5550 <vize_l4::lang::tsrx::dom::module+0x28c0>
  4b5505:      	movl	$0x7, %edx
  4b550a:      	movq	%r15, %rdi
  4b550d:      	leaq	-0x42bd69(%rip), %rsi   # 0x897ab <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x51b>
  4b5514:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5519:      	movq	0x10(%r12), %rsi
  4b551e:      	movq	0x18(%r12), %rdx
  4b5523:      	movq	%r15, %rdi
  4b5526:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b552b:      	movq	%r15, %rdi
  4b552e:      	movl	$0x29, %esi
  4b5533:      	callq	*0x473ef(%rip)          # 0x4fc928 <writev+0x4fc928>
  4b5539:      	jmp	0x4b5562 <vize_l4::lang::tsrx::dom::module+0x28d2>
  4b553b:      	nopl	(%rax,%rax)
  4b5540:      	movl	$0x4, %r13d
  4b5546:      	leaq	-0x46909d(%rip), %rsi   # 0x4c4b0 <anon.40b6a71b19c7dfc2b0caf0d74984ec07.0.llvm.6500254443474248067>
  4b554d:      	jmp	0x4b5597 <vize_l4::lang::tsrx::dom::module+0x2907>
  4b554f:      	nop
  4b5550:      	movq	0x10(%r12), %rsi
  4b5555:      	movq	0x18(%r12), %rdx
  4b555a:      	movq	%r15, %rdi
  4b555d:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5562:      	movl	$0x2, %r13d
  4b5568:      	cmpb	$0x0, 0x22(%r12)
  4b556e:      	je	0x4b5590 <vize_l4::lang::tsrx::dom::module+0x2900>
  4b5570:      	movl	$0x13, %edx
  4b5575:      	movq	%r15, %rdi
  4b5578:      	leaq	-0x42bdcd(%rip), %rsi   # 0x897b2 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x522>
  4b557f:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5584:      	leaq	-0x42bdc6(%rip), %rsi   # 0x897c5 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x535>
  4b558b:      	jmp	0x4b5597 <vize_l4::lang::tsrx::dom::module+0x2907>
  4b558d:      	nopl	(%rax)
  4b5590:      	leaq	-0x42bdd2(%rip), %rsi   # 0x897c5 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x535>
  4b5597:      	movq	%r15, %rdi
  4b559a:      	movq	%r13, %rdx
  4b559d:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b55a2:      	addq	$0x18, %rbx
  4b55a6:      	cmpq	%r14, %rbx
  4b55a9:      	jne	0x4b5430 <vize_l4::lang::tsrx::dom::module+0x27a0>
  4b55af:      	leaq	-0x42bdf1(%rip), %rsi   # 0x897c5 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x535>
  4b55b6:      	movq	%r15, %rdi
  4b55b9:      	movq	0x28(%rsp), %rdx
  4b55be:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b55c3:      	movl	$0x2, %edx
  4b55c8:      	movq	%r15, %rdi
  4b55cb:      	leaq	-0x42be0d(%rip), %rsi   # 0x897c5 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x535>
  4b55d2:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b55d7:      	cmpq	$0x0, 0x3a0(%rsp)
  4b55e0:      	je	0x4b55f0 <vize_l4::lang::tsrx::dom::module+0x2960>
  4b55e2:      	movq	0x3a8(%rsp), %rdi
  4b55ea:      	callq	*0x471d8(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b55f0:      	movq	%r15, %rdi
  4b55f3:      	movl	$0x29, %esi
  4b55f8:      	callq	*0x4732a(%rip)          # 0x4fc928 <writev+0x4fc928>
  4b55fe:      	cmpb	$0x1, 0x70(%rsp)
  4b5603:      	je	0x4b4960 <vize_l4::lang::tsrx::dom::module+0x1cd0>
  4b5609:      	movq	%r15, %rdi
  4b560c:      	movl	$0x3b, %esi
  4b5611:      	callq	*0x47311(%rip)          # 0x4fc928 <writev+0x4fc928>
  4b5617:      	jmp	0x4b4960 <vize_l4::lang::tsrx::dom::module+0x1cd0>
  4b561c:      	leaq	0x28(%rcx), %rdx
  4b5620:      	movl	$0x2c, %esi
  4b5625:      	jmp	0x4b564b <vize_l4::lang::tsrx::dom::module+0x29bb>
  4b5627:      	movl	$0x4, %esi
  4b562c:      	movq	%rcx, %rdx
  4b562f:      	jmp	0x4b564b <vize_l4::lang::tsrx::dom::module+0x29bb>
  4b5631:      	leaq	0x90(%rcx), %rdx
  4b5638:      	movl	$0x94, %esi
  4b563d:      	jmp	0x4b564b <vize_l4::lang::tsrx::dom::module+0x29bb>
  4b563f:      	leaq	0xa0(%rcx), %rdx
  4b5646:      	movl	$0xa4, %esi
  4b564b:      	movl	0x14(%rax), %eax
  4b564e:      	movl	%eax, 0x230(%rsp)
  4b5655:      	addq	%rsi, %rcx
  4b5658:      	incl	%r14d
  4b565b:      	movl	$0x7, %eax
  4b5660:      	movq	%rax, 0x98(%rsp)
  4b5668:      	leaq	-0x42bea8(%rip), %rax   # 0x897c7 <anon.314badc08f0abbecfddbbdd4babbae69.6.llvm.17802825556263615916+0x537>
  4b566f:      	movq	%rax, 0xb8(%rsp)
  4b5677:      	movq	%rdi, %rsi
  4b567a:      	jmp	0x4b4da2 <vize_l4::lang::tsrx::dom::module+0x2112>
  4b567f:      	cmpq	$0x15, %rbx
  4b5683:      	jae	0x4b56ad <vize_l4::lang::tsrx::dom::module+0x2a1d>
  4b5685:      	movl	$0x1, %edx
  4b568a:      	movq	%rdi, %r12
  4b568d:      	movq	%rbx, %rsi
  4b5690:      	leaq	0x3a0(%rsp), %rcx
  4b5698:      	callq	0x4661a0 <core::slice::sort::shared::smallsort::insertion_sort_shift_left::<(&vize_l4::lang::tsrx::names::Read, &vize_l4::lang::tsrx::props::Prop), <[(&vize_l4::lang::tsrx::names::Read, &vize_l4::lang::tsrx::props::Prop)]>::sort_by_key<u32, vize_l4::lang::tsrx::dom::body::{closure#2}>::{closure#0}>>
  4b569d:      	movq	0x6b0(%rsp), %rax
  4b56a5:      	movq	%r12, %rdi
  4b56a8:      	jmp	0x4b4ec9 <vize_l4::lang::tsrx::dom::module+0x2239>
  4b56ad:      	movq	%rdi, %r12
  4b56b0:      	movq	%rbx, %rsi
  4b56b3:      	leaq	0x3a0(%rsp), %rdx
  4b56bb:      	callq	*0x4a2a7(%rip)          # 0x4ff968 <writev+0x4ff968>
  4b56c1:      	jmp	0x4b569d <vize_l4::lang::tsrx::dom::module+0x2a0d>
  4b56c3:      	movq	%rbx, %rdi
  4b56c6:      	movl	$0x1, %esi
  4b56cb:      	movq	0x18(%rsp), %rax
  4b56d0:      	cmpl	%eax, %ebx
  4b56d2:      	jbe	0x4b56d8 <vize_l4::lang::tsrx::dom::module+0x2a48>
  4b56d4:      	xorl	%edx, %edx
  4b56d6:      	jmp	0x4b5727 <vize_l4::lang::tsrx::dom::module+0x2a97>
  4b56d8:      	movl	%eax, %edx
  4b56da:      	cmpq	%rdi, %rax
  4b56dd:      	je	0x4b56f6 <vize_l4::lang::tsrx::dom::module+0x2a66>
  4b56df:      	testl	%ebx, %ebx
  4b56e1:      	je	0x4b56ee <vize_l4::lang::tsrx::dom::module+0x2a5e>
  4b56e3:      	movq	0x8(%rsp), %rax
  4b56e8:      	cmpb	$-0x41, (%rax,%rdi)
  4b56ec:      	jle	0x4b56d4 <vize_l4::lang::tsrx::dom::module+0x2a44>
  4b56ee:      	shrq	$0x20, 0x18(%rsp)
  4b56f4:      	jne	0x4b5703 <vize_l4::lang::tsrx::dom::module+0x2a73>
  4b56f6:      	subq	%rdi, %rdx
  4b56f9:      	movq	0x8(%rsp), %rsi
  4b56fe:      	addq	%rdi, %rsi
  4b5701:      	jmp	0x4b5727 <vize_l4::lang::tsrx::dom::module+0x2a97>
  4b5703:      	movq	%rdx, %rax
  4b5706:      	subq	%rdi, %rax
  4b5709:      	movq	0x8(%rsp), %rsi
  4b570e:      	addq	%rsi, %rdi
  4b5711:      	xorl	%ecx, %ecx
  4b5713:      	cmpb	$-0x40, (%rsi,%rdx)
  4b5717:      	cmovgeq	%rax, %rcx
  4b571b:      	movl	$0x1, %esi
  4b5720:      	cmovgeq	%rdi, %rsi
  4b5724:      	movq	%rcx, %rdx
  4b5727:      	leaq	0x140(%rsp), %rdi
  4b572f:      	callq	0x4b1fe0 <<compact_str::repr::Repr>::push_str>
  4b5734:      	movq	0x150(%rsp), %rax
  4b573c:      	movq	0x50(%rsp), %rcx
  4b5741:      	movq	%rax, 0x18(%rcx)
  4b5745:      	movdqu	0x140(%rsp), %xmm0
  4b574e:      	movdqu	%xmm0, 0x8(%rcx)
  4b5753:      	movq	$0x0, (%rcx)
  4b575a:      	cmpq	$0x0, 0x550(%rsp)
  4b5763:      	je	0x4b5773 <vize_l4::lang::tsrx::dom::module+0x2ae3>
  4b5765:      	movq	0x558(%rsp), %rdi
  4b576d:      	callq	*0x47055(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b5773:      	leaq	0x78(%rsp), %rdi
  4b5778:      	callq	0x42d360 <<alloc::vec::Vec<(vize_l4::lang::tsrx::names::Names, alloc::vec::Vec<&str>, compact_str::CompactString)> as core::ops::drop::Drop>::drop>
  4b577d:      	cmpq	$0x0, 0x78(%rsp)
  4b5783:      	je	0x4b5793 <vize_l4::lang::tsrx::dom::module+0x2b03>
  4b5785:      	movq	0x80(%rsp), %rdi
  4b578d:      	callq	*0x47035(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b5793:      	movq	0x118(%rsp), %rbx
  4b579b:      	movq	0x120(%rsp), %r14
  4b57a3:      	testq	%r14, %r14
  4b57a6:      	je	0x4b581a <vize_l4::lang::tsrx::dom::module+0x2b8a>
  4b57a8:      	decq	0xc8(%rsp)
  4b57b0:      	movl	$0x1, %r15d
  4b57b6:      	movq	0x4700b(%rip), %r12     # 0x4fc7c8 <writev+0x4fc7c8>
  4b57bd:      	movq	%rbx, %r13
  4b57c0:      	jmp	0x4b57ed <vize_l4::lang::tsrx::dom::module+0x2b5d>
  4b57c2:      	nopw	%cs:(%rax,%rax)
  4b57d0:      	movl	$0x10, %ecx
  4b57d5:      	cmpq	$0x0, 0x8(%r13)
  4b57da:      	je	0x4b57e4 <vize_l4::lang::tsrx::dom::module+0x2b54>
  4b57dc:      	movq	(%r13,%rcx), %rdi
  4b57e1:      	callq	*%r12
  4b57e4:      	addq	$0x78, %r13
  4b57e8:      	decq	%r14
  4b57eb:      	je	0x4b581a <vize_l4::lang::tsrx::dom::module+0x2b8a>
  4b57ed:      	movq	(%r13), %rax
  4b57f1:      	movq	%rax, %rcx
  4b57f4:      	xorq	0xc8(%rsp), %rcx
  4b57fc:      	testq	%rax, %rax
  4b57ff:      	cmovnsq	%r15, %rcx
  4b5803:      	testq	%rcx, %rcx
  4b5806:      	je	0x4b57e4 <vize_l4::lang::tsrx::dom::module+0x2b54>
  4b5808:      	cmpq	$0x1, %rcx
  4b580c:      	jne	0x4b57d0 <vize_l4::lang::tsrx::dom::module+0x2b40>
  4b580e:      	movl	$0x8, %ecx
  4b5813:      	testq	%rax, %rax
  4b5816:      	jne	0x4b57dc <vize_l4::lang::tsrx::dom::module+0x2b4c>
  4b5818:      	jmp	0x4b57e4 <vize_l4::lang::tsrx::dom::module+0x2b54>
  4b581a:      	cmpq	$0x0, 0x110(%rsp)
  4b5823:      	je	0x4b582e <vize_l4::lang::tsrx::dom::module+0x2b9e>
  4b5825:      	movq	%rbx, %rdi
  4b5828:      	callq	*0x46f9a(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b582e:      	movq	0x50(%rsp), %rax
  4b5833:      	addq	$0x838, %rsp            # imm = 0x838
  4b583a:      	popq	%rbx
  4b583b:      	popq	%r12
  4b583d:      	popq	%r13
  4b583f:      	popq	%r14
  4b5841:      	popq	%r15
  4b5843:      	popq	%rbp
  4b5844:      	retq
  4b5845:      	callq	*0x4712d(%rip)          # 0x4fc978 <writev+0x4fc978>
  4b584b:      	testq	%rax, %rax
  4b584e:      	jne	0x4b3e6f <vize_l4::lang::tsrx::dom::module+0x11df>
  4b5854:      	leaq	0x468dd(%rip), %rdi     # 0x4fc138 <anon.314badc08f0abbecfddbbdd4babbae69.187.llvm.17802825556263615916+0x18>
  4b585b:      	callq	*0x4709f(%rip)          # 0x4fc900 <writev+0x4fc900>
  4b5861:      	jmp	0x4b58a0 <vize_l4::lang::tsrx::dom::module+0x2c10>
  4b5863:      	movq	0x350(%rsp), %rdi
  4b586b:      	callq	*0x46f57(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b5871:      	cmpb	$-0x28, %bl
  4b5874:      	movq	0x10(%rsp), %rbx
  4b5879:      	jne	0x4b42c0 <vize_l4::lang::tsrx::dom::module+0x1630>
  4b587f:      	movq	0x368(%rsp), %rdi
  4b5887:      	callq	*0x46f3b(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b588d:      	jmp	0x4b42c0 <vize_l4::lang::tsrx::dom::module+0x1630>
  4b5892:      	movl	$0x8, %edi
  4b5897:      	movq	%r15, %rsi
  4b589a:      	callq	*0x46f60(%rip)          # 0x4fc800 <writev+0x4fc800>
  4b58a0:      	ud2
  4b58a2:      	movq	%rax, %rbx
  4b58a5:      	cmpq	$0x0, 0x6b0(%rsp)
  4b58ae:      	je	0x4b5dbc <vize_l4::lang::tsrx::dom::module+0x312c>
  4b58b4:      	movq	%r12, %rdi
  4b58b7:      	jmp	0x4b5db6 <vize_l4::lang::tsrx::dom::module+0x3126>
  4b58bc:      	jmp	0x4b5976 <vize_l4::lang::tsrx::dom::module+0x2ce6>
  4b58c1:      	movq	%rax, %rbx
  4b58c4:      	jmp	0x4b5b57 <vize_l4::lang::tsrx::dom::module+0x2ec7>
  4b58c9:      	movq	%rax, %rbx
  4b58cc:      	movb	$0x1, %bpl
  4b58cf:      	jmp	0x4b5c52 <vize_l4::lang::tsrx::dom::module+0x2fc2>
  4b58d4:      	movq	%rax, %rbx
  4b58d7:      	jmp	0x4b5aeb <vize_l4::lang::tsrx::dom::module+0x2e5b>
  4b58dc:      	movq	%rax, %rbx
  4b58df:      	leaq	0x660(%rsp), %rdi
  4b58e7:      	callq	0x4abce0 <core::ptr::drop_glue::<vize_l4::targets::dom::artifact::options::BindingTable>>
  4b58ec:      	jmp	0x4b5c8b <vize_l4::lang::tsrx::dom::module+0x2ffb>
  4b58f1:      	movq	%rax, %rbx
  4b58f4:      	movb	$0x1, %bpl
  4b58f7:      	jmp	0x4b5c6c <vize_l4::lang::tsrx::dom::module+0x2fdc>
  4b58fc:      	movq	%rax, %rbx
  4b58ff:      	jmp	0x4b5cb8 <vize_l4::lang::tsrx::dom::module+0x3028>
  4b5904:      	movq	%rax, %rbx
  4b5907:      	jmp	0x4b5cc5 <vize_l4::lang::tsrx::dom::module+0x3035>
  4b590c:      	movq	%rax, %rbx
  4b590f:      	cmpq	$0x0, 0x78(%rsp)
  4b5915:      	je	0x4b5e26 <vize_l4::lang::tsrx::dom::module+0x3196>
  4b591b:      	movq	0x80(%rsp), %rdi
  4b5923:      	callq	*0x46e9f(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b5929:      	jmp	0x4b5e26 <vize_l4::lang::tsrx::dom::module+0x3196>
  4b592e:      	movq	%rax, %rbx
  4b5931:      	jmp	0x4b5e26 <vize_l4::lang::tsrx::dom::module+0x3196>
  4b5936:      	movq	%rax, %rbx
  4b5939:      	leaq	(%r15,%rbp), %rax
  4b593d:      	addq	$0x78, %rax
  4b5941:      	movq	%rax, 0xd0(%rsp)
  4b5949:      	movq	0x10(%rsp), %rax
  4b594e:      	movq	0x20(%rsp), %rcx
  4b5953:      	addq	%rcx, %rax
  4b5956:      	addq	$0x120, %rax            # imm = 0x120
  4b595c:      	movq	%rax, 0xe8(%rsp)
  4b5964:      	leaq	0x2a8(%rsp), %rdi
  4b596c:      	callq	0x4ab790 <core::ptr::drop_glue::<vize_l0::diag::Diagnostic>>
  4b5971:      	jmp	0x4b5bbe <vize_l4::lang::tsrx::dom::module+0x2f2e>
  4b5976:      	movq	%rax, %rbx
  4b5979:      	cmpq	$0x0, 0x550(%rsp)
  4b5982:      	jne	0x4b5dd1 <vize_l4::lang::tsrx::dom::module+0x3141>
  4b5988:      	jmp	0x4b5ddf <vize_l4::lang::tsrx::dom::module+0x314f>
  4b598d:      	movq	%rax, %rbx
  4b5990:      	jmp	0x4b5e11 <vize_l4::lang::tsrx::dom::module+0x3181>
  4b5995:      	movq	%rax, %rbx
  4b5998:      	movb	$0x1, %bpl
  4b599b:      	jmp	0x4b5df2 <vize_l4::lang::tsrx::dom::module+0x3162>
  4b59a0:      	movq	%rax, %rbx
  4b59a3:      	cmpq	$0x0, 0x78(%rsp)
  4b59a9:      	je	0x4b5deb <vize_l4::lang::tsrx::dom::module+0x315b>
  4b59af:      	movq	0x80(%rsp), %rdi
  4b59b7:      	callq	*0x46e0b(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b59bd:      	jmp	0x4b5deb <vize_l4::lang::tsrx::dom::module+0x315b>
  4b59c2:      	movq	%rax, %rbx
  4b59c5:      	movq	0x40(%rsp), %rax
  4b59ca:      	addq	%rbp, %rax
  4b59cd:      	addq	$0x78, %rax
  4b59d1:      	movq	%rax, 0xd0(%rsp)
  4b59d9:      	movq	0x10(%rsp), %rax
  4b59de:      	movq	0x20(%rsp), %rcx
  4b59e3:      	addq	%rcx, %rax
  4b59e6:      	addq	$0x120, %rax            # imm = 0x120
  4b59ec:      	movq	%rax, 0xe8(%rsp)
  4b59f4:      	leaq	0x140(%rsp), %rdi
  4b59fc:      	callq	0x4abe30 <core::ptr::drop_glue::<(vize_l4::lang::tsrx::names::Names, alloc::vec::Vec<&str>, compact_str::CompactString)>>
  4b5a01:      	xorl	%ebp, %ebp
  4b5a03:      	jmp	0x4b5c52 <vize_l4::lang::tsrx::dom::module+0x2fc2>
  4b5a08:      	movq	%rax, %rbx
  4b5a0b:      	leaq	(%r15,%rbp), %rax
  4b5a0f:      	addq	$0x78, %rax
  4b5a13:      	movq	%rax, 0xd0(%rsp)
  4b5a1b:      	movq	0x10(%rsp), %rax
  4b5a20:      	movq	0x20(%rsp), %rcx
  4b5a25:      	addq	%rcx, %rax
  4b5a28:      	addq	$0x120, %rax            # imm = 0x120
  4b5a2e:      	movq	%rax, 0xe8(%rsp)
  4b5a36:      	jmp	0x4b5cb8 <vize_l4::lang::tsrx::dom::module+0x3028>
  4b5a3b:      	jmp	0x4b5d86 <vize_l4::lang::tsrx::dom::module+0x30f6>
  4b5a40:      	movq	%rax, %rbx
  4b5a43:      	movq	0x40(%rsp), %rax
  4b5a48:      	addq	%rbp, %rax
  4b5a4b:      	addq	$0x78, %rax
  4b5a4f:      	movq	%rax, 0xd0(%rsp)
  4b5a57:      	movq	0x10(%rsp), %rax
  4b5a5c:      	movq	0x20(%rsp), %rcx
  4b5a61:      	addq	%rcx, %rax
  4b5a64:      	addq	$0x120, %rax            # imm = 0x120
  4b5a6a:      	movq	%rax, 0xe8(%rsp)
  4b5a72:      	leaq	0x660(%rsp), %rdi
  4b5a7a:      	callq	0x4abce0 <core::ptr::drop_glue::<vize_l4::targets::dom::artifact::options::BindingTable>>
  4b5a7f:      	jmp	0x4b5cc5 <vize_l4::lang::tsrx::dom::module+0x3035>
  4b5a84:      	movq	%rax, %rbx
  4b5a87:      	movq	0x40(%rsp), %rax
  4b5a8c:      	addq	%rbp, %rax
  4b5a8f:      	addq	$0x78, %rax
  4b5a93:      	movq	%rax, 0xd0(%rsp)
  4b5a9b:      	movq	0x10(%rsp), %rax
  4b5aa0:      	movq	0x20(%rsp), %rcx
  4b5aa5:      	addq	%rcx, %rax
  4b5aa8:      	addq	$0x120, %rax            # imm = 0x120
  4b5aae:      	movq	%rax, 0xe8(%rsp)
  4b5ab6:      	xorl	%ebp, %ebp
  4b5ab8:      	jmp	0x4b5c6c <vize_l4::lang::tsrx::dom::module+0x2fdc>
  4b5abd:      	movq	%rax, %rbx
  4b5ac0:      	leaq	(%r15,%rbp), %rax
  4b5ac4:      	addq	$0x78, %rax
  4b5ac8:      	movq	%rax, 0xd0(%rsp)
  4b5ad0:      	movq	0x10(%rsp), %rax
  4b5ad5:      	movq	0x20(%rsp), %rcx
  4b5ada:      	addq	%rcx, %rax
  4b5add:      	addq	$0x120, %rax            # imm = 0x120
  4b5ae3:      	movq	%rax, 0xe8(%rsp)
  4b5aeb:      	movb	$0x1, %bpl
  4b5aee:      	jmp	0x4b5c5f <vize_l4::lang::tsrx::dom::module+0x2fcf>
  4b5af3:      	movq	%rax, %rbx
  4b5af6:      	leaq	(%r15,%rbp), %rax
  4b5afa:      	addq	$0x78, %rax
  4b5afe:      	movq	%rax, 0xd0(%rsp)
  4b5b06:      	movq	0x10(%rsp), %rax
  4b5b0b:      	movq	0x20(%rsp), %rcx
  4b5b10:      	addq	%rcx, %rax
  4b5b13:      	addq	$0x120, %rax            # imm = 0x120
  4b5b19:      	movq	%rax, 0xe8(%rsp)
  4b5b21:      	movb	$0x1, %bpl
  4b5b24:      	jmp	0x4b5c8d <vize_l4::lang::tsrx::dom::module+0x2ffd>
  4b5b29:      	movq	%rax, %rbx
  4b5b2c:      	leaq	(%r15,%rbp), %rax
  4b5b30:      	addq	$0x78, %rax
  4b5b34:      	movq	%rax, 0xd0(%rsp)
  4b5b3c:      	movq	0x10(%rsp), %rax
  4b5b41:      	movq	0x20(%rsp), %rcx
  4b5b46:      	addq	%rcx, %rax
  4b5b49:      	addq	$0x120, %rax            # imm = 0x120
  4b5b4f:      	movq	%rax, 0xe8(%rsp)
  4b5b57:      	leaq	0x1e8(%rsp), %rdi
  4b5b5f:      	callq	0x4abb20 <core::ptr::drop_glue::<vize_l4::lang::tsrx::names::Names>>
  4b5b64:      	jmp	0x4b5cb8 <vize_l4::lang::tsrx::dom::module+0x3028>
  4b5b69:      	movq	%rax, %rbx
  4b5b6c:      	jmp	0x4b5ddf <vize_l4::lang::tsrx::dom::module+0x314f>
  4b5b71:      	jmp	0x4b5d86 <vize_l4::lang::tsrx::dom::module+0x30f6>
  4b5b76:      	jmp	0x4b5d8b <vize_l4::lang::tsrx::dom::module+0x30fb>
  4b5b7b:      	movq	%rax, %rbx
  4b5b7e:      	leaq	0x5f8(%rsp), %rdi
  4b5b86:      	callq	0x48a6d0 <<smallvec::SmallVec<[vize_l4::lang::tsrx::names::Names; 1]> as core::ops::drop::Drop>::drop>
  4b5b8b:      	jmp	0x4b5e11 <vize_l4::lang::tsrx::dom::module+0x3181>
  4b5b90:      	movq	%rax, %rbx
  4b5b93:      	leaq	(%r15,%rbp), %rax
  4b5b97:      	addq	$0x78, %rax
  4b5b9b:      	movq	%rax, 0xd0(%rsp)
  4b5ba3:      	movq	0x10(%rsp), %rax
  4b5ba8:      	movq	0x20(%rsp), %rcx
  4b5bad:      	addq	%rcx, %rax
  4b5bb0:      	addq	$0x120, %rax            # imm = 0x120
  4b5bb6:      	movq	%rax, 0xe8(%rsp)
  4b5bbe:      	movb	$0x1, %bpl
  4b5bc1:      	leaq	0x140(%rsp), %rdi
  4b5bc9:      	callq	0x4ab9f0 <core::ptr::drop_glue::<vize_l2::analysis::pass_facts::L2Analyses>>
  4b5bce:      	jmp	0x4b5c6c <vize_l4::lang::tsrx::dom::module+0x2fdc>
  4b5bd3:      	callq	*0x46c9f(%rip)          # 0x4fc878 <writev+0x4fc878>
  4b5bd9:      	movq	%rax, %rbx
  4b5bdc:      	testq	%r15, %r15
  4b5bdf:      	je	0x4b5bf5 <vize_l4::lang::tsrx::dom::module+0x2f65>
  4b5be1:      	movq	%r14, %rdi
  4b5be4:      	callq	0x4ceab0 <core::ptr::drop_glue::<vize_l2::lang::tsrx::TsrxRegion> (.llvm.17725997927558240309)>
  4b5be9:      	addq	$0x120, %r14            # imm = 0x120
  4b5bf0:      	incq	%r15
  4b5bf3:      	jne	0x4b5be1 <vize_l4::lang::tsrx::dom::module+0x2f51>
  4b5bf5:      	movb	$0x1, %bpl
  4b5bf8:      	cmpq	$0x0, 0x48(%rsp)
  4b5bfe:      	jne	0x4b5d6f <vize_l4::lang::tsrx::dom::module+0x30df>
  4b5c04:      	jmp	0x4b5de1 <vize_l4::lang::tsrx::dom::module+0x3151>
  4b5c09:      	callq	*0x46c69(%rip)          # 0x4fc878 <writev+0x4fc878>
  4b5c0f:      	movq	%rax, %rbx
  4b5c12:      	movq	0x40(%rsp), %rax
  4b5c17:      	addq	%rbp, %rax
  4b5c1a:      	addq	$0x78, %rax
  4b5c1e:      	movq	%rax, 0xd0(%rsp)
  4b5c26:      	movq	0x10(%rsp), %rax
  4b5c2b:      	movq	0x20(%rsp), %rcx
  4b5c30:      	addq	%rcx, %rax
  4b5c33:      	addq	$0x120, %rax            # imm = 0x120
  4b5c39:      	movq	%rax, 0xe8(%rsp)
  4b5c41:      	movb	$0x1, %bpl
  4b5c44:      	cmpb	$-0x28, 0x2bf(%rsp)
  4b5c4c:      	je	0x4b5cda <vize_l4::lang::tsrx::dom::module+0x304a>
  4b5c52:      	leaq	0x320(%rsp), %rdi
  4b5c5a:      	callq	0x4abca0 <core::ptr::drop_glue::<vize_l4::targets::dom::artifact::entry::DomEmit>>
  4b5c5f:      	leaq	0x550(%rsp), %rdi
  4b5c67:      	callq	0x4ab9f0 <core::ptr::drop_glue::<vize_l2::analysis::pass_facts::L2Analyses>>
  4b5c6c:      	leaq	0x3a0(%rsp), %rdi
  4b5c74:      	callq	0x4ab890 <core::ptr::drop_glue::<vize_l1_to_l2::lower::Lowered>>
  4b5c79:      	leaq	0x660(%rsp), %rdi
  4b5c81:      	callq	0x4abce0 <core::ptr::drop_glue::<vize_l4::targets::dom::artifact::options::BindingTable>>
  4b5c86:      	testb	%bpl, %bpl
  4b5c89:      	je	0x4b5cc5 <vize_l4::lang::tsrx::dom::module+0x3035>
  4b5c8b:      	xorl	%ebp, %ebp
  4b5c8d:      	cmpq	$0x0, 0x308(%rsp)
  4b5c96:      	je	0x4b5ca6 <vize_l4::lang::tsrx::dom::module+0x3016>
  4b5c98:      	movq	0xb0(%rsp), %rdi
  4b5ca0:      	callq	*0x46b22(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b5ca6:      	leaq	0x1e8(%rsp), %rdi
  4b5cae:      	callq	0x4abb20 <core::ptr::drop_glue::<vize_l4::lang::tsrx::names::Names>>
  4b5cb3:      	testb	%bpl, %bpl
  4b5cb6:      	je	0x4b5cc5 <vize_l4::lang::tsrx::dom::module+0x3035>
  4b5cb8:      	leaq	0x6b0(%rsp), %rdi
  4b5cc0:      	callq	0x4ab580 <core::ptr::drop_glue::<vize_l2::artifact::L2TemplateParts>>
  4b5cc5:      	movb	$0x1, %bpl
  4b5cc8:      	leaq	0xe0(%rsp), %rdi
  4b5cd0:      	callq	0x4d5730 <<alloc::vec::into_iter::IntoIter<vize_l2::lang::tsrx::TsrxRegion> as core::ops::drop::Drop>::drop>
  4b5cd5:      	jmp	0x4b5de1 <vize_l4::lang::tsrx::dom::module+0x3151>
  4b5cda:      	movq	0x2a8(%rsp), %rdi
  4b5ce2:      	callq	*0x46ae0(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b5ce8:      	jmp	0x4b5c52 <vize_l4::lang::tsrx::dom::module+0x2fc2>
  4b5ced:      	movq	%rax, %rbx
  4b5cf0:      	testq	%r15, %r15
  4b5cf3:      	je	0x4b5d14 <vize_l4::lang::tsrx::dom::module+0x3084>
  4b5cf5:      	addq	$0x120, %r14            # imm = 0x120
  4b5cfc:      	negq	%r15
  4b5cff:      	nop
  4b5d00:      	movq	%r14, %rdi
  4b5d03:      	callq	0x421140 <core::ptr::drop_glue::<vize_l2::lang::tsrx::TsrxRegion> (.llvm.17427008784645220122)>
  4b5d08:      	addq	$0x120, %r14            # imm = 0x120
  4b5d0f:      	decq	%r15
  4b5d12:      	jne	0x4b5d00 <vize_l4::lang::tsrx::dom::module+0x3070>
  4b5d14:      	movq	0xa0(%rsp), %rax
  4b5d1c:      	cmpq	$0x0, (%rax)
  4b5d20:      	je	0x4b5e1e <vize_l4::lang::tsrx::dom::module+0x318e>
  4b5d26:      	movq	0x10(%rsp), %rdi
  4b5d2b:      	callq	*0x46a97(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b5d31:      	movq	%rbx, %rdi
  4b5d34:      	callq	0x4d7470 <_Unwind_Resume@plt>
  4b5d39:      	callq	*0x46b39(%rip)          # 0x4fc878 <writev+0x4fc878>
  4b5d3f:      	jmp	0x4b5d8b <vize_l4::lang::tsrx::dom::module+0x30fb>
  4b5d41:      	movq	%rax, %rbx
  4b5d44:      	testq	%r15, %r15
  4b5d47:      	je	0x4b5d67 <vize_l4::lang::tsrx::dom::module+0x30d7>
  4b5d49:      	addq	$0x120, %r14            # imm = 0x120
  4b5d50:      	negq	%r15
  4b5d53:      	movq	%r14, %rdi
  4b5d56:      	callq	0x4ceab0 <core::ptr::drop_glue::<vize_l2::lang::tsrx::TsrxRegion> (.llvm.17725997927558240309)>
  4b5d5b:      	addq	$0x120, %r14            # imm = 0x120
  4b5d62:      	decq	%r15
  4b5d65:      	jne	0x4b5d53 <vize_l4::lang::tsrx::dom::module+0x30c3>
  4b5d67:      	movb	$0x1, %bpl
  4b5d6a:      	testq	%r13, %r13
  4b5d6d:      	je	0x4b5de1 <vize_l4::lang::tsrx::dom::module+0x3151>
  4b5d6f:      	movq	0x10(%rsp), %rdi
  4b5d74:      	callq	*0x46a4e(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b5d7a:      	jmp	0x4b5de1 <vize_l4::lang::tsrx::dom::module+0x3151>
  4b5d7c:      	callq	*0x46af6(%rip)          # 0x4fc878 <writev+0x4fc878>
  4b5d82:      	jmp	0x4b5d8b <vize_l4::lang::tsrx::dom::module+0x30fb>
  4b5d84:      	jmp	0x4b5d8b <vize_l4::lang::tsrx::dom::module+0x30fb>
  4b5d86:      	movq	%rax, %rbx
  4b5d89:      	jmp	0x4b5dbc <vize_l4::lang::tsrx::dom::module+0x312c>
  4b5d8b:      	movq	%rax, %rbx
  4b5d8e:      	cmpq	$0x0, 0x3a0(%rsp)
  4b5d97:      	je	0x4b5dbc <vize_l4::lang::tsrx::dom::module+0x312c>
  4b5d99:      	movq	0x3a8(%rsp), %rdi
  4b5da1:      	jmp	0x4b5db6 <vize_l4::lang::tsrx::dom::module+0x3126>
  4b5da3:      	movq	%rax, %rbx
  4b5da6:      	cmpq	$0x0, 0x68(%rsp)
  4b5dac:      	je	0x4b5dbc <vize_l4::lang::tsrx::dom::module+0x312c>
  4b5dae:      	movq	0xa8(%rsp), %rdi
  4b5db6:      	callq	*0x46a0c(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b5dbc:      	cmpb	$-0x28, 0x157(%rsp)
  4b5dc4:      	je	0x4b5e3b <vize_l4::lang::tsrx::dom::module+0x31ab>
  4b5dc6:      	cmpq	$0x0, 0x550(%rsp)
  4b5dcf:      	je	0x4b5ddf <vize_l4::lang::tsrx::dom::module+0x314f>
  4b5dd1:      	movq	0x558(%rsp), %rdi
  4b5dd9:      	callq	*0x469e9(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b5ddf:      	xorl	%ebp, %ebp
  4b5de1:      	leaq	0x78(%rsp), %rdi
  4b5de6:      	callq	0x4ab320 <core::ptr::drop_glue::<alloc::vec::Vec<(vize_l4::lang::tsrx::names::Names, alloc::vec::Vec<&str>, compact_str::CompactString)>>>
  4b5deb:      	testb	%bpl, %bpl
  4b5dee:      	je	0x4b5e26 <vize_l4::lang::tsrx::dom::module+0x3196>
  4b5df0:      	xorl	%ebp, %ebp
  4b5df2:      	leaq	0x248(%rsp), %rdi
  4b5dfa:      	callq	0x4aaae0 <core::ptr::drop_glue::<smallvec::IntoIter<[vize_l4::lang::tsrx::names::Names; 1]>>>
  4b5dff:      	leaq	0x110(%rsp), %rdi
  4b5e07:      	callq	0x4aac10 <core::ptr::drop_glue::<alloc::vec::Vec<vize_l4::lang::tsrx::component::Component>>>
  4b5e0c:      	testb	%bpl, %bpl
  4b5e0f:      	je	0x4b5e1e <vize_l4::lang::tsrx::dom::module+0x318e>
  4b5e11:      	movq	0xa0(%rsp), %rdi
  4b5e19:      	callq	0x4ab930 <core::ptr::drop_glue::<vize_l2::lang::tsrx::TsrxL2Templates>>
  4b5e1e:      	movq	%rbx, %rdi
  4b5e21:      	callq	0x4d7470 <_Unwind_Resume@plt>
  4b5e26:      	leaq	0x110(%rsp), %rdi
  4b5e2e:      	callq	0x4aac10 <core::ptr::drop_glue::<alloc::vec::Vec<vize_l4::lang::tsrx::component::Component>>>
  4b5e33:      	movq	%rbx, %rdi
  4b5e36:      	callq	0x4d7470 <_Unwind_Resume@plt>
  4b5e3b:      	movq	0x140(%rsp), %rdi
  4b5e43:      	callq	*0x4697f(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  4b5e49:      	cmpq	$0x0, 0x550(%rsp)
  4b5e52:      	je	0x4b5ddf <vize_l4::lang::tsrx::dom::module+0x314f>
  4b5e54:      	jmp	0x4b5dd1 <vize_l4::lang::tsrx::dom::module+0x3141>
  4b5e59:      	callq	*0x46a19(%rip)          # 0x4fc878 <writev+0x4fc878>
